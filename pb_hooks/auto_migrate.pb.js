// 织间 zhijian —— 启动自动迁移（集合定义同步）
//
// PocketBase 每次启动都会在 onBootstrap 里检查一次：
//   1. 读 src/modules/*/migrations/*.json（容器里是 /app/migrations/*.json）
//   2. 算全部 JSON 内容的指纹，和 pb_data/auto_migrate.stamp 比对
//   3. 指纹没变 → 直接跳过，不碰数据库
//   4. 指纹变了 → 以 JSON 为准逐个集合处理：
//        - 不存在 → 新建（new Collection(def)）；relation 依赖未就绪时下一轮重试
//        - 已存在 → 规则按 JSON 覆盖；索引只增不删；字段缺失则补，
//                   同类型非系统字段按 JSON 同步属性（不改类型、不删字段）
//        - users（内置 auth 集合）：只补扩展字段/索引/规则，不会重建
//   5. 全部成功才写 stamp；有失败项不写，下次启动重试
//
// 注意：
//   - 支持 PocketBase JSVM 的全部字段构造器（text/number/bool/email/editor/json/
//     file/relation/select/date/autodate/url/geoPoint）。
//   - 以代码里的迁移 JSON 为准：后台手动改过的集合规则/字段，会在下次 JSON 变化时被覆盖。
//   - menu 模块跳过：它是脚手架 demo（集合 id pbc_1234567890 的 parent 引用自己，
//     新建时报 relation 不存在，而且本来就不在 APP_MODULES 白名单里）。
//   - 首次运行（没有 stamp 文件）会对所有集合同步一遍，之后只要 JSON 不变就不会再写。
//   - 所有辅助函数必须内联在 onBootstrap 回调内（v0.40 handler 隔离：顶层函数不可见）。

onBootstrap(function (e) {
    e.next();

    try {
        // 按 JSON 的 type 造字段对象（jsvm 各字段类型有各自的构造类）
        function makeField(fd) {
            switch (fd.type) {
                case "text": return new TextField(fd);
                case "number": return new NumberField(fd);
                case "bool": return new BoolField(fd);
                case "email": return new EmailField(fd);
                case "editor": return new EditorField(fd);
                case "json": return new JSONField(fd);
                case "file": return new FileField(fd);
                case "relation": return new RelationField(fd);
                case "select": return new SelectField(fd);
                case "date": return new DateField(fd);
                case "autodate": return new AutodateField(fd);
                case "url": return new URLField(fd);
                case "geoPoint": return new GeoPointField(fd);
                default: return null;
            }
        }

        // 1) 收集迁移 JSON 文件
        var files = [];

        function pushJsonFiles(dir) {
            var entries = null;
            try {
                entries = $os.readDir(dir);
            } catch (err) {
                return;
            }
            for (var i = 0; i < entries.length; i++) {
                var nm = entries[i].name();
                if (nm.length > 5 && nm.slice(-5) === ".json") {
                    files.push(dir + "/" + nm);
                }
            }
        }

        // 容器里：Dockerfile 把 migrations 拷到了 /app/migrations
        pushJsonFiles("/app/migrations");

        // 本地开发：<项目根>/src/modules/<模块>/migrations/*.json
        var modulesDir = __hooks + "/../src/modules";
        var mods = null;
        try {
            mods = $os.readDir(modulesDir);
        } catch (err) {
            mods = null;
        }
        if (mods) {
            for (var m = 0; m < mods.length; m++) {
                if (mods[m].isDir() && mods[m].name() !== "menu") {
                    pushJsonFiles(modulesDir + "/" + mods[m].name() + "/migrations");
                }
            }
        }

        if (files.length === 0) return;
        files.sort();

        // 2) 读全部定义 + 算指纹
        var combined = "";
        var defs = [];
        for (var f = 0; f < files.length; f++) {
            try {
                var raw = toString($os.readFile(files[f]));
                combined = combined + "\n--\n" + raw;
                var arr = JSON.parse(raw);
                if (arr && arr.length) {
                    for (var j = 0; j < arr.length; j++) {
                        if (!(arr[j] && arr[j].name && arr[j].fields)) continue;
                        // menu 模块是脚手架 demo：system_menu 的 parent 字段指向不存在的集合 id，
                        // 在容器里 /app/migrations 是平铺的（本地开发按模块目录跳过了 menu），
                        // 不排除会每轮启动都失败并阻止写 stamp
                        if (arr[j].name === "system_menu" || arr[j].id === "pbc_1234567890") continue;
                        defs.push(arr[j]);
                    }
                }
            } catch (err2) {
                console.log("[auto_migrate] 读取失败 " + files[f] + ": " + String(err2));
            }
        }
        if (defs.length === 0) return;

        // djb2 字符串指纹（goja ES5）
        var h = 5381;
        for (var c = 0; c < combined.length; c++) {
            h = ((h * 33) ^ combined.charCodeAt(c)) >>> 0;
        }
        var stamp = String(h) + ":" + files.length + ":" + defs.length;

        // 3) 和上次比对
        var stampFile = $app.dataDir() + "/auto_migrate.stamp";
        var last = "";
        try {
            last = toString($os.readFile(stampFile));
        } catch (err3) {
            last = "";
        }
        if (last === stamp) return;

        // 4) 逐个应用集合定义：多轮重试，解决 relation 目标集合尚未创建的顺序依赖
        var failCount = 0;
        var queue = defs.slice();
        for (var round = 0; round < 5 && queue.length > 0; round++) {
            var nextQueue = [];
            for (var d = 0; d < queue.length; d++) {
                var def = queue[d];
            try {
                var existing = null;
                try {
                    existing = $app.findCollectionByNameOrId(def.name);
                } catch (err4) {
                    existing = null;
                }

                if (!existing) {
                    // 内置 auth 集合（users）只做扩展，缺失时不重建
                    if (def.type === "auth" || def.name === "users") {
                        console.log("[auto_migrate] 跳过缺失的内置集合 " + def.name);
                        continue;
                    }
                    // 新集合：直接按 JSON 构造
                    var col = new Collection(def);
                    $app.save(col);
                    console.log("[auto_migrate] 新建集合 " + def.name);
                    continue;
                }

                // 已存在：规则按 JSON 覆盖；字段只补缺失（已有字段绝不动，避免丢列数据）
                var changed = false;

                var ruleKeys = ["listRule", "viewRule", "createRule", "updateRule", "deleteRule"];
                for (var r = 0; r < ruleKeys.length; r++) {
                    var rk = ruleKeys[r];
                    if (def[rk] === undefined) continue;
                    var curVal = existing[rk];
                    var newVal = def[rk];
                    if (String(curVal) !== String(newVal)) {
                        existing[rk] = newVal;
                        changed = true;
                    }
                }

                // 索引：JSON 里的补进去（合并去重；不删除已有索引，避免误删系统索引）
                if (def.indexes !== undefined) {
                    try {
                        var curIndexes = existing.indexes || [];
                        var mergedIndexes = [];
                        for (var ci = 0; ci < curIndexes.length; ci++) {
                            if (mergedIndexes.indexOf(curIndexes[ci]) === -1) mergedIndexes.push(curIndexes[ci]);
                        }
                        for (var di = 0; di < (def.indexes || []).length; di++) {
                            if (mergedIndexes.indexOf(def.indexes[di]) === -1) mergedIndexes.push(def.indexes[di]);
                        }
                        if (mergedIndexes.length !== curIndexes.length) {
                            existing.indexes = mergedIndexes;
                            changed = true;
                        }
                    } catch (errIdx) {
                        // 比不了就算了，不影响主流程
                    }
                }

                // 字段：缺失则补；已存在且同类型则按 JSON 同步属性（不改类型、不删字段）
                var addedFields = 0;
                var syncedFields = 0;
                for (var fj = 0; fj < def.fields.length; fj++) {
                    var fd = def.fields[fj];
                    if (!fd || !fd.name) continue;
                    var found = null;
                    try {
                        found = existing.fields.getByName(fd.name);
                    } catch (err5) {
                        found = null;
                    }
                    if (!found) {
                        var nf = makeField(fd);
                        if (nf) {
                            existing.fields.add(nf);
                            addedFields++;
                            changed = true;
                        } else {
                            console.log("[auto_migrate] 不支持的字段类型: " + def.name + "." + fd.name + " (" + fd.type + ")");
                        }
                        continue;
                    }
                    // 已有系统字段不动；类型变更跳过（需人工处理）
                    if (fd.system || found.getSystem()) continue;
                    var oldType = String(found.type());
                    if (oldType !== String(fd.type)) {
                        console.log(
                            "[auto_migrate] 跳过字段类型变更 " + def.name + "." + fd.name +
                            " (" + oldType + " -> " + fd.type + ")"
                        );
                        continue;
                    }
                    var nfSync = makeField(fd);
                    if (nfSync) {
                        try {
                            existing.fields.add(nfSync);
                            syncedFields++;
                            changed = true;
                        } catch (errSync) {
                            console.log("[auto_migrate] 同步字段失败 " + def.name + "." + fd.name + ": " + String(errSync));
                        }
                    }
                }

                if (changed) {
                    $app.save(existing);
                    console.log(
                        "[auto_migrate] 更新集合 " + def.name +
                        "（补字段 " + addedFields + "，同步字段 " + syncedFields + "）"
                    );
                }
                } catch (err6) {
                    nextQueue.push(def);
                    console.log(
                        "[auto_migrate] 应用失败(第 " + (round + 1) + " 轮) " +
                        def.name + ": " + String(err6)
                    );
                }
            }
            queue = nextQueue;
            if (queue.length === 0) break;
        }
        failCount = queue.length;
        if (failCount > 0) {
            var failedNames = [];
            for (var fq = 0; fq < queue.length; fq++) failedNames.push(queue[fq].name);
            console.log("[auto_migrate] 重试后仍失败: " + failedNames.join(", "));
        }

        // 5) 全成功才写标记
        if (failCount === 0) {
            try {
                $os.writeFile(stampFile, stamp, 420); // 420 = 0644
            } catch (err7) {
                console.log("[auto_migrate] 写标记失败: " + String(err7));
            }
            console.log("[auto_migrate] 完成，已检查 " + defs.length + " 个集合定义");
        } else {
            console.log("[auto_migrate] 有 " + failCount + " 个失败，不写标记，下次启动重试");
        }
    } catch (errAll) {
        console.log("[auto_migrate] 异常: " + String(errAll));
    }
});
