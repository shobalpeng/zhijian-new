// 织间 zhijian —— 旅游：MT Photos 足迹同步 + 只读代理
//
// 所有接口均要求已登录（$apis.requireAuth）。对 MT Photos 只做只读查询：
//   GET  /api/zhijian/travel-settings     读取配置（api_key 只回 hasApiKey）
//   POST /api/zhijian/travel-settings     保存配置（apiKey 留空 = 保持原值）
//   POST /api/zhijian/travel-test         测试 MT 连接（图库列表）
//   POST /api/zhijian/travel-sync         同步地点足迹到 travel_places
//   POST /api/zhijian/travel-place-hidden 隐藏/恢复某个城市或国家
//   GET  /api/zhijian/travel-city-files   某城市/国家的照片列表（精简）
//   GET  /api/zhijian/travel-thumb        图片缩略图代理（不暴露 MT API Key / auth_code）
//
// 注意：辅助函数必须内联在 handler 内部（v0.40，顶层函数在 handler 内不可见）。

// ---------- 读取配置 ----------
routerAdd("GET", "/api/zhijian/travel-settings", function (e) {
    function readSettings() {
        var rec = null;
        try {
            var list = $app.findAllRecords("app_settings");
            if (list && list.length > 0) rec = list[0];
        } catch (err) {
            rec = null;
        }
        return rec;
    }
    var rec = readSettings();
    var minPhotos = 10;
    if (rec) {
        var v = rec.get("mt_min_photos");
        if (v !== null && v !== undefined && v !== "") minPhotos = Number(v) || 0;
    }
    return e.json(200, {
        ok: true,
        baseUrl: rec ? (rec.getString("mt_base_url") || "") : "",
        hasApiKey: rec ? !!rec.getString("mt_api_key") : false,
        galleryIds: rec ? (rec.getString("mt_gallery_ids") || "") : "",
        homeCity: rec ? (rec.getString("mt_home_city") || "") : "",
        minPhotos: minPhotos,
        tmapKey: rec ? (rec.getString("tmap_key") || "") : "",
        lastSyncAt: rec ? (rec.getString("mt_last_sync_at") || "") : "",
    });
}, $apis.requireAuth());

// ---------- 保存配置 ----------
routerAdd("POST", "/api/zhijian/travel-settings", function (e) {
    function readSettings() {
        var rec = null;
        try {
            var list = $app.findAllRecords("app_settings");
            if (list && list.length > 0) rec = list[0];
        } catch (err) {
            rec = null;
        }
        return rec;
    }
    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};

    var baseUrl = String(b.baseUrl === undefined || b.baseUrl === null ? "" : b.baseUrl).trim().replace(/\/+$/, "");
    var apiKey = String(b.apiKey === undefined || b.apiKey === null ? "" : b.apiKey).trim();
    var galleryIds = String(b.galleryIds === undefined || b.galleryIds === null ? "" : b.galleryIds).trim();
    var homeCity = String(b.homeCity === undefined || b.homeCity === null ? "" : b.homeCity).trim();
    var tmapKey = String(b.tmapKey === undefined || b.tmapKey === null ? "" : b.tmapKey).trim();
    var minPhotos = Number(b.minPhotos === undefined || b.minPhotos === null || b.minPhotos === "" ? 10 : b.minPhotos);
    if (!isFinite(minPhotos) || minPhotos < 0) minPhotos = 10;
    minPhotos = Math.floor(minPhotos);

    try {
        var rec = readSettings();
        if (!rec) {
            var coll = $app.findCollectionByNameOrId("app_settings");
            rec = new Record(coll);
        }
        rec.set("mt_base_url", baseUrl);
        if (apiKey) rec.set("mt_api_key", apiKey);
        rec.set("mt_gallery_ids", galleryIds);
        rec.set("mt_home_city", homeCity);
        rec.set("mt_min_photos", minPhotos);
        rec.set("tmap_key", tmapKey);
        $app.save(rec);

        // 常驻城市变化时，重算已有足迹的 is_home（不用等下次同步）
        try {
            var homeStripped = homeCity.replace(/市$/, "");
            var places = $app.findAllRecords("travel_places");
            for (var pi = 0; pi < places.length; pi++) {
                var pr = places[pi];
                var pname = pr.getString("name") || "";
                var want = false;
                if (homeCity) {
                    var pStripped = pname.replace(/市$/, "");
                    want = pname === homeCity || pStripped === homeStripped || pr.getString("key") === homeCity;
                }
                if (pr.getBool("is_home") !== want) {
                    pr.set("is_home", want);
                    $app.save(pr);
                }
            }
        } catch (errHome) {
            // 重算失败不影响配置保存
        }
    } catch (err) {
        return e.json(500, { ok: false, error: "保存失败：" + err });
    }

    return e.json(200, {
        ok: true,
        baseUrl: baseUrl,
        hasApiKey: !!rec.getString("mt_api_key"),
        galleryIds: galleryIds,
        homeCity: homeCity,
        minPhotos: minPhotos,
        tmapKey: tmapKey,
    });
}, $apis.requireAuth());

// ---------- 测试 MT 连接 ----------
routerAdd("POST", "/api/zhijian/travel-test", function (e) {
    function readSettings() {
        var rec = null;
        try {
            var list = $app.findAllRecords("app_settings");
            if (list && list.length > 0) rec = list[0];
        } catch (err) {
            rec = null;
        }
        return rec;
    }
    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};
    var inputBaseUrl = String(b.baseUrl === undefined || b.baseUrl === null ? "" : b.baseUrl).trim().replace(/\/+$/, "");
    var inputApiKey = String(b.apiKey === undefined || b.apiKey === null ? "" : b.apiKey).trim();
    var rec = readSettings();
    var savedBaseUrl = rec ? (rec.getString("mt_base_url") || "").replace(/\/+$/, "") : "";
    var savedApiKey = rec ? (rec.getString("mt_api_key") || "") : "";
    var baseUrl = inputBaseUrl || savedBaseUrl;
    var apiKey = inputApiKey || savedApiKey;
    if (!baseUrl || !apiKey) {
        return e.json(400, { ok: false, error: "请先填写 MT Photos 地址与 API Key" });
    }
    try {
        var res = $http.send({
            url: baseUrl + "/gateway/myGalleryList",
            method: "GET",
            headers: { "x-api-key": apiKey },
            timeout: 15,
        });
        if (res.statusCode !== 200) {
            return e.json(502, {
                ok: false,
                error: "MT Photos 返回 HTTP " + res.statusCode + "：" + toString(res.body).slice(0, 200),
            });
        }
        var galleries = res.json || [];
        return e.json(200, { ok: true, galleries: galleries });
    } catch (err) {
        return e.json(502, { ok: false, error: "连接 MT Photos 失败：" + err });
    }
}, $apis.requireAuth());

// ---------- 同步地点足迹 ----------
routerAdd("POST", "/api/zhijian/travel-sync", function (e) {
    function readSettings() {
        var rec = null;
        try {
            var list = $app.findAllRecords("app_settings");
            if (list && list.length > 0) rec = list[0];
        } catch (err) {
            rec = null;
        }
        return rec;
    }
    var rec = readSettings();
    var baseUrl = rec ? (rec.getString("mt_base_url") || "").replace(/\/+$/, "") : "";
    var apiKey = rec ? (rec.getString("mt_api_key") || "") : "";
    if (!baseUrl || !apiKey) {
        return e.json(400, { ok: false, error: "请先在设置里填写 MT Photos 地址与 API Key" });
    }
    var galleryIds = rec.getString("mt_gallery_ids") || "1";
    var homeCity = (rec.getString("mt_home_city") || "").trim();
    var homeStripped = homeCity.replace(/市$/, "");

    function setSyncProgress(stage, current, total) {
        try {
            var fresh = null;
            var fl = $app.findAllRecords("app_settings");
            if (fl && fl.length > 0) fresh = fl[0];
            if (!fresh) return;
            fresh.set("mt_sync_stage", stage);
            fresh.set("mt_sync_current", current || 0);
            fresh.set("mt_sync_total", total || 0);
            $app.save(fresh);
        } catch (errProg) {
            // 进度写不进去不影响同步
        }
    }

    var res;
    try {
        res = $http.send({
            url: baseUrl + "/gateway/addressCountByCity?galleryIds=" + encodeURIComponent(galleryIds) + "&type=city",
            method: "GET",
            headers: { "x-api-key": apiKey },
            timeout: 30,
        });
    } catch (err) {
        return e.json(502, { ok: false, error: "连接 MT Photos 失败：" + err });
    }
    if (res.statusCode !== 200) {
        return e.json(502, { ok: false, error: "MT Photos 返回 HTTP " + res.statusCode + "：" + toString(res.body).slice(0, 200) });
    }
    var data = res.json;
    if (!Array.isArray(data)) {
        return e.json(502, { ok: false, error: "MT Photos 返回格式异常" });
    }

    var coll;
    try {
        coll = $app.findCollectionByNameOrId("travel_places");
    } catch (errColl) {
        return e.json(500, { ok: false, error: "缺少 travel_places 集合，请重启 PocketBase 以自动迁移" });
    }

    // 预先载入现有记录，按 key 建索引
    var existing = {};
    try {
        var old = $app.findAllRecords("travel_places");
        for (var i = 0; i < old.length; i++) {
            existing[old[i].getString("key")] = old[i];
        }
    } catch (errOld) {
        existing = {};
    }

    var seen = {};
    var placesForVisits = [];
    var cityCount = 0;
    var countryCount = 0;
    var saved = 0;
    var skipped = 0;

    setSyncProgress("places", 0, data.length);

    for (var j = 0; j < data.length; j++) {
        var it = data[j];
        if (!it || !it.name || !it.groupType) continue;
        var name = String(it.name).trim();
        var kind = String(it.groupType) === "country" ? "country" : "city";
        var key = String(it.id || name).trim();
        if (!name || !key) continue;

        // 城市条目只接受行政区划后缀的名称（过滤掉「中华人民共和国」「南海」等脏数据）
        if (kind === "city" && !/(市|州|地区|盟|特别行政区|省|自治区)$/.test(name)) {
            skipped++;
            continue;
        }

        var count = Number(it.count) || 0;
        var coverMd5 = it.cover_md5 ? String(it.cover_md5) : "";
        var countryCode = kind === "country" ? String(it.countryCode || "").toUpperCase() : "";

        var isHome = false;
        if (homeCity) {
            var nameStripped = name.replace(/市$/, "");
            if (name === homeCity || nameStripped === homeStripped || key === homeCity) isHome = true;
        }

        try {
            var r = existing[key];
            if (!r) {
                r = new Record(coll);
                r.set("key", key);
                r.set("hidden", false);
            }
            r.set("name", name);
            r.set("kind", kind);
            r.set("country_code", countryCode);
            r.set("count", count);
            r.set("cover_md5", coverMd5);
            r.set("is_home", isHome);
            r.set("archived", false);
            $app.save(r);
            seen[key] = true;
            placesForVisits.push({ key: key, name: name, kind: kind, countryCode: countryCode, isHome: isHome });
            saved++;
            if (kind === "country") countryCount++;
            else cityCount++;
            if (saved % 10 === 0) setSyncProgress("places", j + 1, data.length);
        } catch (errOne) {
            console.log("[travel-sync] 保存失败 " + key + ": " + String(errOne));
        }
    }
    setSyncProgress("places", data.length, data.length);

    // 按年聚合 + 按天聚合：调用 MT 的按月汇总接口，写 travel_visits / travel_days
    var visitsSaved = 0;
    var visitsFailed = 0;
    var daysSaved = 0;
    var dayImgRe = /(JPEG|JPG|PNG|GIF|WEBP|BMP|TIFF|TIF|HEIC|HEIF|HIF|AVIF|DNG|RAW)/i;
    try {
        var visitsColl = $app.findCollectionByNameOrId("travel_visits");
        var existingVisits = {};
        var oldVisits = $app.findAllRecords("travel_visits");
        for (var oi = 0; oi < oldVisits.length; oi++) {
            var ov = oldVisits[oi];
            existingVisits[ov.getString("place_key") + "|" + String(ov.getInt("year"))] = ov;
        }
        var keepVisitKeys = {};
        var visitOk = {};

        var daysColl = null;
        try {
            daysColl = $app.findCollectionByNameOrId("travel_days");
        } catch (errDaysColl) {
            daysColl = null;
        }
        var existingDays = {};
        if (daysColl) {
            try {
                var oldDays = $app.findAllRecords("travel_days");
                for (var od = 0; od < oldDays.length; od++) {
                    var odr = oldDays[od];
                    existingDays[odr.getString("place_key") + "|" + odr.getString("day")] = odr;
                }
            } catch (errOldDays) {
                existingDays = {};
            }
        }
        var keepDayKeys = {};
        var dayOk = {};

        setSyncProgress("timeline", 0, placesForVisits.length);

        for (var vi = 0; vi < placesForVisits.length; vi++) {
            var pv = placesForVisits[vi];
            setSyncProgress("timeline", vi + 1, placesForVisits.length);
            // 常驻城市不参与足迹/时间线展示，直接跳过最大的那个 timeline 请求
            if (pv.isHome) {
                visitOk[pv.key] = true;
                if (daysColl) dayOk[pv.key] = true;
                continue;
            }
            var tlUrl = baseUrl + "/gateway/filesInAddressV2Timeline?galleryIds=" + encodeURIComponent(galleryIds);
            if (pv.kind === "country") {
                tlUrl += "&type=country&countryCode=" + encodeURIComponent(pv.countryCode || "");
            } else {
                tlUrl += "&type=city&city=" + encodeURIComponent(pv.name);
            }
            var tlRes;
            try {
                tlRes = $http.send({
                    url: tlUrl,
                    method: "GET",
                    headers: { "x-api-key": apiKey },
                    timeout: 30,
                });
            } catch (errTL) {
                visitsFailed++;
                continue;
            }
            if (!tlRes || tlRes.statusCode !== 200) {
                visitsFailed++;
                continue;
            }
            var tlJson = tlRes.json || {};
            var months = tlJson.list || [];
            var yearMap = {};
            for (var mi = 0; mi < months.length; mi++) {
                var mm = months[mi] || {};
                var yy = Number(mm.year) || 0;
                var cnt = Number(mm.count) || 0;
                if (yy <= 0 || cnt <= 0) continue;
                var mon = Number(mm.month) || 0;
                var label = String(yy) + "-" + (mon < 10 ? "0" : "") + String(mon);
                var yv = yearMap[yy];
                if (!yv) {
                    yv = { count: 0, first_month: "", last_month: "" };
                    yearMap[yy] = yv;
                }
                yv.count += cnt;
                if (mon >= 1 && mon <= 12) {
                    if (!yv.first_month || label < yv.first_month) yv.first_month = label;
                    if (!yv.last_month || label > yv.last_month) yv.last_month = label;
                }
            }
            visitOk[pv.key] = true;

            // 按天聚合（extra 里是每月的逐日分组）；常驻城市不入旅游时间线
            if (daysColl) {
                dayOk[pv.key] = true;
                if (!pv.isHome) {
                    var dayMap = {};
                    var extra = tlJson.extra || {};
                    for (var xk in extra) {
                        if (!Object.prototype.hasOwnProperty.call(extra, xk)) continue;
                        var bucket = extra[xk] || {};
                        var xgroups = bucket.result || [];
                        for (var xg = 0; xg < xgroups.length; xg++) {
                            var xgrp = xgroups[xg] || {};
                            var dstr = String(xgrp.day || "").trim();
                            if (!/^\d{4}-\d{2}-\d{2}$/.test(dstr)) continue;
                            var xlist = xgrp.list || [];
                            var xcnt = 0;
                            for (var xi = 0; xi < xlist.length; xi++) {
                                var xf = xlist[xi] || {};
                                if (!(xf.MD5 || xf.md5)) continue;
                                var xft = String(xf.fileType || "");
                                if (xft && !dayImgRe.test(xft)) continue;
                                xcnt++;
                            }
                            if (xcnt <= 0) continue;
                            dayMap[dstr] = (dayMap[dstr] || 0) + xcnt;
                        }
                    }
                    for (var dk in dayMap) {
                        if (!Object.prototype.hasOwnProperty.call(dayMap, dk)) continue;
                        var dkey = pv.key + "|" + dk;
                        keepDayKeys[dkey] = true;
                        try {
                            var dr = existingDays[dkey];
                            if (!dr) {
                                dr = new Record(daysColl);
                                dr.set("day", dk);
                                dr.set("place_key", pv.key);
                            }
                            dr.set("place_name", pv.name);
                            dr.set("kind", pv.kind);
                            dr.set("count", dayMap[dk]);
                            $app.save(dr);
                            daysSaved++;
                        } catch (errDSave) {
                            console.log("[travel-sync] 保存日足迹失败 " + dkey + ": " + String(errDSave));
                        }
                    }
                }
            }

            for (var yk in yearMap) {
                if (!Object.prototype.hasOwnProperty.call(yearMap, yk)) continue;
                var ydata = yearMap[yk];
                var vkey = pv.key + "|" + yk;
                keepVisitKeys[vkey] = true;
                try {
                    var vr = existingVisits[vkey];
                    if (!vr) {
                        vr = new Record(visitsColl);
                        vr.set("place_key", pv.key);
                        vr.set("year", Number(yk));
                    }
                    vr.set("count", ydata.count);
                    vr.set("first_month", ydata.first_month);
                    vr.set("last_month", ydata.last_month);
                    $app.save(vr);
                    visitsSaved++;
                } catch (errVSave) {
                    console.log("[travel-sync] 保存年份失败 " + vkey + ": " + String(errVSave));
                }
            }
        }
        // 清理已不存在的地点 / 已无照片的年份（拉取失败的地点保留旧数据，避免误删）
        for (var ek in existingVisits) {
            if (!Object.prototype.hasOwnProperty.call(existingVisits, ek)) continue;
            if (keepVisitKeys[ek]) continue;
            var oldV = existingVisits[ek];
            var pk2 = oldV.getString("place_key");
            if (visitOk[pk2] || !seen[pk2]) {
                try {
                    $app.delete(oldV);
                } catch (errVDel) {
                    // 忽略单条删除失败
                }
            }
        }
        // 清理按天记录：已无照片的日期 / 不再出现的地点 / 已变成常驻城市的地点
        if (daysColl) {
            for (var ekd in existingDays) {
                if (!Object.prototype.hasOwnProperty.call(existingDays, ekd)) continue;
                if (keepDayKeys[ekd]) continue;
                var oldD = existingDays[ekd];
                var pkd = oldD.getString("place_key");
                if (dayOk[pkd] || !seen[pkd]) {
                    try {
                        $app.delete(oldD);
                    } catch (errDDel) {
                        // 忽略单条删除失败
                    }
                }
            }
        }
    } catch (errVisits) {
        console.log("[travel-sync] 年份聚合失败: " + String(errVisits));
    }

    // MT 里不再出现的地点改为归档（保留自定义封面 / 隐藏状态等用户配置，不物理删除）
    var archivedCount = 0;
    try {
        var allNow = $app.findAllRecords("travel_places");
        for (var k = 0; k < allNow.length; k++) {
            var rk = allNow[k].getString("key");
            if (!seen[rk]) {
                try {
                    if (!allNow[k].getBool("archived")) {
                        allNow[k].set("archived", true);
                        $app.save(allNow[k]);
                        archivedCount++;
                    }
                } catch (errArch) {
                    // 忽略单条归档失败
                }
            }
        }
    } catch (errClean) {
        // 忽略清理失败
    }

    var syncedAt = new Date().toISOString().replace("T", " ").replace(/\.\d{3}Z$/, ".000Z");
    try {
        var freshRec = null;
        var freshList = $app.findAllRecords("app_settings");
        if (freshList && freshList.length > 0) freshRec = freshList[0];
        if (freshRec) {
            freshRec.set("mt_last_sync_at", syncedAt);
            freshRec.set("mt_sync_stage", "");
            freshRec.set("mt_sync_current", 0);
            freshRec.set("mt_sync_total", 0);
            $app.save(freshRec);
        }
    } catch (errSaveTime) {
        // 时间写不进去不影响同步结果
    }

    return e.json(200, {
        ok: true,
        total: saved,
        cities: cityCount,
        countries: countryCount,
        skipped: skipped,
        deleted: 0,
        archived: archivedCount,
        years: visitsSaved,
        yearsFailed: visitsFailed,
        days: daysSaved,
        syncedAt: syncedAt,
    });
}, $apis.requireAuth());

// ---------- 同步进度 ----------
routerAdd("GET", "/api/zhijian/travel-sync-status", function (e) {
    var rec = null;
    try {
        var list = $app.findAllRecords("app_settings");
        if (list && list.length > 0) rec = list[0];
    } catch (errStatus) {
        rec = null;
    }
    return e.json(200, {
        ok: true,
        stage: rec ? (rec.getString("mt_sync_stage") || "") : "",
        current: rec ? (rec.getInt("mt_sync_current") || 0) : 0,
        total: rec ? (rec.getInt("mt_sync_total") || 0) : 0,
    });
}, $apis.requireAuth());

// ---------- 隐藏 / 恢复地点 ----------
routerAdd("POST", "/api/zhijian/travel-place-hidden", function (e) {
    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};
    var key = String(b.key || "").trim();
    var hidden = !!b.hidden;
    if (!key) return e.json(400, { ok: false, error: "缺少地点 key" });

    var r = null;
    try {
        r = $app.findFirstRecordByFilter("travel_places", "key = {:k}", { k: key });
    } catch (err) {
        r = null;
    }
    if (!r) return e.json(404, { ok: false, error: "找不到该地点" });

    try {
        r.set("hidden", hidden);
        $app.save(r);
    } catch (errSave) {
        return e.json(500, { ok: false, error: "操作失败：" + errSave });
    }
    return e.json(200, { ok: true, key: key, hidden: hidden });
}, $apis.requireAuth());

// ---------- 自定义地点封面（md5 传空 = 恢复 MT 默认封面） ----------
routerAdd("POST", "/api/zhijian/travel-place-cover", function (e) {
    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};
    var key = String(b.key || "").trim();
    var md5 = String(b.md5 || "").trim();
    if (!key) return e.json(400, { ok: false, error: "缺少地点 key" });
    if (md5 && !/^[a-fA-F0-9]{32}$/.test(md5)) {
        return e.json(400, { ok: false, error: "md5 不合法" });
    }
    var r = null;
    try {
        r = $app.findFirstRecordByFilter("travel_places", "key = {:k}", { k: key });
    } catch (errFind) {
        r = null;
    }
    if (!r) return e.json(404, { ok: false, error: "找不到该地点" });
    try {
        r.set("custom_cover_md5", md5);
        $app.save(r);
    } catch (errSaveCover) {
        return e.json(500, { ok: false, error: "保存失败：" + errSaveCover });
    }
    return e.json(200, { ok: true, key: key, custom_cover_md5: md5 });
}, $apis.requireAuth());

// ---------- 某城市 / 国家的照片（精简结果） ----------
routerAdd("GET", "/api/zhijian/travel-city-files", function (e) {
    function readSettings() {
        var rec = null;
        try {
            var list = $app.findAllRecords("app_settings");
            if (list && list.length > 0) rec = list[0];
        } catch (err) {
            rec = null;
        }
        return rec;
    }
    var info = e.requestInfo();
    var q = (info && info.query) ? info.query : {};
    var key = String(q.key || "").trim();
    var limit = Number(q.limit || 48);
    if (!isFinite(limit) || limit < 1) limit = 48;
    if (limit > 120) limit = 120;
    if (!key) return e.json(400, { ok: false, error: "缺少地点 key" });

    var rec = readSettings();
    var baseUrl = rec ? (rec.getString("mt_base_url") || "").replace(/\/+$/, "") : "";
    var apiKey = rec ? (rec.getString("mt_api_key") || "") : "";
    if (!baseUrl || !apiKey) return e.json(400, { ok: false, error: "MT Photos 尚未配置" });

    var place = null;
    try {
        place = $app.findFirstRecordByFilter("travel_places", "key = {:k}", { k: key });
    } catch (errFind) {
        place = null;
    }
    if (!place) return e.json(404, { ok: false, error: "找不到该地点" });

    var kind = place.getString("kind");
    var galleryIds = rec.getString("mt_gallery_ids") || "1";
    var year = String(q.year || "").trim();
    var byYear = /^\d{4}$/.test(year);

    var res;
    if (byYear) {
        var monthList = [];
        for (var mo = 1; mo <= 12; mo++) {
            monthList.push(year + "-" + (mo < 10 ? "0" : "") + String(mo));
        }
        var monthBody = {
            galleryIds: galleryIds,
            type: kind === "country" ? "country" : "city",
            monthList: monthList,
        };
        if (kind === "country") monthBody.countryCode = place.getString("country_code") || "";
        else monthBody.city = place.getString("name") || "";
        try {
            res = $http.send({
                url: baseUrl + "/gateway/filesInAddressV2TimelineMonth",
                method: "POST",
                headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
                body: JSON.stringify(monthBody),
                timeout: 30,
            });
        } catch (errYearFetch) {
            return e.json(502, { ok: false, error: "连接 MT Photos 失败：" + errYearFetch });
        }
        if (res.statusCode !== 200 && res.statusCode !== 201) {
            return e.json(502, { ok: false, error: "MT Photos 返回 HTTP " + res.statusCode });
        }
    } else {
        var url = baseUrl + "/gateway/filesInAddressV2?galleryIds=" + encodeURIComponent(galleryIds);
        if (kind === "country") {
            url += "&type=country&countryCode=" + encodeURIComponent(place.getString("country_code") || "");
        } else {
            url += "&type=city&city=" + encodeURIComponent(place.getString("name") || "");
        }
        try {
            res = $http.send({
                url: url,
                method: "GET",
                headers: { "x-api-key": apiKey },
                timeout: 30,
            });
        } catch (err) {
            return e.json(502, { ok: false, error: "连接 MT Photos 失败：" + err });
        }
        if (res.statusCode !== 200) {
            return e.json(502, { ok: false, error: "MT Photos 返回 HTTP " + res.statusCode });
        }
    }

    var json = res.json || {};
    var imgRe = /(JPEG|JPG|PNG|GIF|WEBP|BMP|TIFF|TIF|HEIC|HEIF|HIF|AVIF|DNG|RAW)/i;
    var groups = [];
    var total = 0;
    if (byYear) {
        for (var mk in json) {
            if (!Object.prototype.hasOwnProperty.call(json, mk)) continue;
            var mres = json[mk] && json[mk].result;
            if (Array.isArray(mres)) {
                for (var mg = 0; mg < mres.length; mg++) groups.push(mres[mg]);
            }
        }
        groups.sort(function (a, b) {
            return String((b && b.day) || "").localeCompare(String((a && a.day) || ""));
        });
        for (var ga = 0; ga < groups.length; ga++) {
            var glist = (groups[ga] && groups[ga].list) || [];
            for (var gi = 0; gi < glist.length; gi++) {
                var gf = glist[gi] || {};
                if (!(gf.MD5 || gf.md5)) continue;
                var gft = String(gf.fileType || "");
                if (gft && !imgRe.test(gft)) continue;
                total++;
            }
        }
    } else {
        groups = json.result || [];
        total = Number(json.totalCount || 0);
    }
    var days = [];
    var shown = 0;
    for (var a = 0; a < groups.length && shown < limit; a++) {
        var g = groups[a] || {};
        var list = g.list || [];
        var items = [];
        for (var b2 = 0; b2 < list.length && shown < limit; b2++) {
            var f = list[b2] || {};
            var md5 = String(f.MD5 || f.md5 || "");
            if (!md5) continue;
            var ft = String(f.fileType || "");
            if (ft && !imgRe.test(ft)) continue;
            items.push({
                id: f.id,
                md5: md5,
                fileType: ft,
                width: f.width || 0,
                height: f.height || 0,
            });
            shown++;
        }
        if (items.length > 0) {
            days.push({ day: g.day || "", addr: g.addr || "", items: items });
        }
    }
    if (!total) total = shown;

    return e.json(200, {
        ok: true,
        key: key,
        name: place.getString("name"),
        total: total,
        shown: shown,
        days: days,
    });
}, $apis.requireAuth());

// ---------- 缩略图代理 ----------
routerAdd("GET", "/api/zhijian/travel-thumb", function (e) {
    function readSettings() {
        var rec = null;
        try {
            var list = $app.findAllRecords("app_settings");
            if (list && list.length > 0) rec = list[0];
        } catch (err) {
            rec = null;
        }
        return rec;
    }
    var info = e.requestInfo();
    var q = (info && info.query) ? info.query : {};
    // <img> 无法带 Authorization 头，这里用查询参数 token 手动校验登录态
    var token = String(q.token || "");
    var authRec = null;
    try {
        if (token) authRec = $app.findAuthRecordByToken(token, "auth");
    } catch (errAuth) {
        authRec = null;
    }
    if (!authRec) return e.json(401, { ok: false, error: "未登录" });
    var md5 = String(q.md5 || "").trim();
    var size = String(q.size || "s260").trim();
    if (!/^[a-fA-F0-9]{32}$/.test(md5)) return e.json(400, { ok: false, error: "md5 不合法" });
    var allowed = { s260: true, h220: true, proxy: true, poster: true };
    if (!allowed[size]) size = "s260";

    var rec = readSettings();
    var baseUrl = rec ? (rec.getString("mt_base_url") || "").replace(/\/+$/, "") : "";
    var apiKey = rec ? (rec.getString("mt_api_key") || "") : "";
    if (!baseUrl || !apiKey) return e.json(400, { ok: false, error: "MT Photos 尚未配置" });

    // 取 / 复用 auth_code（24 小时有效，这里 12 小时刷新一次）
    var authCode = rec.getString("mt_auth_code") || "";
    var at = Number(rec.getString("mt_auth_code_at") || 0) || 0;
    if (!authCode || Date.now() - at > 12 * 3600 * 1000) {
        var tokenRes;
        try {
            tokenRes = $http.send({
                url: baseUrl + "/auth/auth_code",
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ api_key: apiKey }),
                timeout: 15,
            });
        } catch (errToken) {
            return e.json(502, { ok: false, error: "获取图片授权码失败：" + errToken });
        }
        var tokenJson = tokenRes.json || {};
        authCode = String(tokenJson.auth_code || "");
        if ((tokenRes.statusCode !== 200 && tokenRes.statusCode !== 201) || !authCode) {
            return e.json(502, { ok: false, error: "获取图片授权码失败：HTTP " + tokenRes.statusCode });
        }
        try {
            rec.set("mt_auth_code", authCode);
            rec.set("mt_auth_code_at", String(Date.now()));
            $app.save(rec);
        } catch (errSaveToken) {
            // 存不进去就下次再取
        }
    }

    var imgRes;
    try {
        imgRes = $http.send({
            url: baseUrl + "/gateway/" + size + "/" + md5 + "?auth_code=" + encodeURIComponent(authCode),
            method: "GET",
            timeout: 20,
        });
    } catch (errImg) {
        return e.json(502, { ok: false, error: "读取图片失败：" + errImg });
    }
    if (imgRes.statusCode !== 200) {
        return e.json(404, { ok: false, error: "图片不存在或无权访问" });
    }

    var ct = "image/jpeg";
    try {
        var h = imgRes.headers || {};
        var hv = h["Content-Type"] || h["content-type"];
        if (hv) {
            if (Array.isArray(hv)) ct = String(hv[0] || ct);
            else ct = String(hv);
        }
    } catch (errCt) {
        // 用默认 contentType
    }
    try {
        e.response.header().set("Cache-Control", "private, max-age=3600");
    } catch (errCache) {
        // 忽略
    }
    return e.blob(200, ct, imgRes.body);
});
