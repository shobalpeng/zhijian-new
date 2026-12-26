// 织间 zhijian —— 纪念日/生日：全局只允许一个置顶
//
// 前端保存时也会把其余置顶取消，但两个人可能同时操作；这里在写入成功后兜底，
// 保证无论从哪里写（前端、后台、接口）最终都只有一个 is_pinned = true。
//
// 放在 onRecordAfter*Success（事务提交后）执行，避免在外层事务仍持有写锁时 save 失败。
// ⚠️ 必须用第二个参数绑定集合名（tags），且整个回调包在 try/catch 里：
//    未绑定集合时钩子会对所有集合触发，回调里抛错会让本次请求在数据已写入后返回 400。

onRecordAfterCreateSuccess(function (e) {
    try {
        var rec = e.record;
        if (!rec) return;
        if (rec.tableName() !== "anniversaries") return;
        // 生日不支持置顶：若被写入 true（旧数据或接口调用），直接清掉
        if (rec.getString("kind") === "birthday") {
            if (rec.getBool("is_pinned")) {
                rec.set("is_pinned", false);
                $app.save(rec);
            }
            return;
        }
        if (!rec.getBool("is_pinned")) return;
        var others = $app.findRecordsByFilter(
            "anniversaries",
            "(is_pinned = true || is_together = true) && id != {:id}",
            "",
            0,
            0,
            { id: rec.id }
        );
        for (var i = 0; i < others.length; i++) {
            others[i].set("is_pinned", false);
            others[i].set("is_together", false);
            $app.save(others[i]);
        }
    } catch (err) {
        console.log("[anniversaries] 取消其他置顶失败:", String(err));
    }
}, "anniversaries");

onRecordAfterUpdateSuccess(function (e) {
    try {
        var rec = e.record;
        if (!rec) return;
        if (rec.tableName() !== "anniversaries") return;
        // 生日不支持置顶：若被写入 true（旧数据或接口调用），直接清掉
        if (rec.getString("kind") === "birthday") {
            if (rec.getBool("is_pinned")) {
                rec.set("is_pinned", false);
                $app.save(rec);
            }
            return;
        }
        if (!rec.getBool("is_pinned")) return;
        var others = $app.findRecordsByFilter(
            "anniversaries",
            "(is_pinned = true || is_together = true) && id != {:id}",
            "",
            0,
            0,
            { id: rec.id }
        );
        for (var i = 0; i < others.length; i++) {
            others[i].set("is_pinned", false);
            others[i].set("is_together", false);
            $app.save(others[i]);
        }
    } catch (err) {
        console.log("[anniversaries] 取消其他置顶失败:", String(err));
    }
}, "anniversaries");
