// 织间 zhijian —— 企业微信（自建应用）消息推送
//
// 接口（均要求已登录 $apis.requireAuth）：
//   GET  /api/zhijian/notify-settings   读取共用配置 + 当前用户自己的接收人（secret 只回 hasSecret）
//   POST /api/zhijian/notify-settings   保存共用配置（corpsecret 留空 = 保持原值）
//   POST /api/zhijian/notify-touser     保存当前用户自己的接收人
//   POST /api/zhijian/notify            发送消息 body: { title?, content, userId? }
//                                       接收人取目标用户 user_settings.wecom_touser（默认调用者自己）；
//                                       userId 可指定自己或伴侣；有 media_id → mpnews 图文，没有 → text 纯文本
//
// 企业配置（corpid/secret/agentid/media_id）存在 app_settings 单例集合里，两人共用；
// 接收人（wecom_touser）按用户存在 user_settings —— 每人都能设置自己的接收人。
// app_settings 集合 API 规则全为 null —— 只能经这些接口读写。
//
// 企业微信自建应用流程（参考 qinglong notify.js）：
//   gettoken (corpid + corpsecret) → message/send
// mpnews 的 thumb_media_id 需要素材 id（wecom_media_id）：
//   该应用没有永久素材权限（material/add_material 返 48002），media_id 由用户在外部
//   通过素材接口（如 media/upload）自行获取后填到这里。注意临时素材 3 天过期。
//
// 注意：辅助函数必须内联在 handler 内部（v0.40 顶层函数在 handler 内不可见）。

// ---------- 读取配置 ----------
routerAdd("GET", "/api/zhijian/notify-settings", function (e) {
    var me = e.auth;
    if (!me) return e.json(401, { ok: false, error: "未登录" });

    var rec = null;
    try {
        var list = $app.findAllRecords("app_settings");
        if (list && list.length > 0) rec = list[0];
    } catch (err) {
        rec = null;
    }

    // 接收人按用户独立存储：只返回当前登录用户自己设置的值，绝不回显他人的
    var myTouser = "";
    try {
        var us = $app.findFirstRecordByFilter("user_settings", "user = {:uid}", { uid: me.id });
        if (us) myTouser = us.getString("wecom_touser");
    } catch (errUs) {
        myTouser = "";
    }

    return e.json(200, {
        ok: true,
        corpid: rec ? (rec.get("wecom_corpid") || "") : "",
        agentid: rec ? (rec.get("wecom_agentid") || "") : "",
        touser: myTouser,
        mediaId: rec ? (rec.get("wecom_media_id") || "") : "",
        hasSecret: rec ? !!rec.get("wecom_corpsecret") : false,
    });
}, $apis.requireAuth());

// ---------- 保存当前用户的接收人（独立接口，不影响共用配置与对方） ----------
routerAdd("POST", "/api/zhijian/notify-touser", function (e) {
    var me = e.auth;
    if (!me) return e.json(401, { ok: false, error: "未登录" });

    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};
    var touser = (b.touser === undefined || b.touser === null) ? "" : String(b.touser).trim();
    if (!touser) return e.json(400, { ok: false, error: "请填写接收人" });

    try {
        var us = null;
        try {
            us = $app.findFirstRecordByFilter("user_settings", "user = {:uid}", { uid: me.id });
        } catch (errFind) {
            us = null;
        }
        if (!us) {
            var usColl = $app.findCollectionByNameOrId("user_settings");
            us = new Record(usColl);
            us.set("user", me.id);
            us.set("theme", "light");
        }
        us.set("wecom_touser", touser);
        $app.save(us);
    } catch (errUs) {
        return e.json(500, { ok: false, error: "保存接收人失败：" + errUs });
    }

    return e.json(200, { ok: true, touser: touser });
}, $apis.requireAuth());

// ---------- 保存配置 ----------
routerAdd("POST", "/api/zhijian/notify-settings", function (e) {
    var me = e.auth;
    if (!me) return e.json(401, { ok: false, error: "未登录" });

    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};

    function val(name) {
        return (b[name] === undefined || b[name] === null) ? "" : String(b[name]).trim();
    }

    var corpid = val("corpid");
    var secret = val("corpsecret");
    var agentid = val("agentid");
    var mediaId = val("mediaId");

    if (!corpid) return e.json(400, { ok: false, error: "请填写企业ID" });
    if (!agentid) return e.json(400, { ok: false, error: "请填写应用 AgentId" });
    if (isNaN(Number(agentid))) return e.json(400, { ok: false, error: "AgentId 必须是数字" });

    var rec = null;
    try {
        var list = $app.findAllRecords("app_settings");
        if (list && list.length > 0) rec = list[0];
    } catch (err) {
        rec = null;
    }

    if (!rec) {
        var collection = $app.findCollectionByNameOrId("app_settings");
        rec = new Record(collection);
    }

    rec.set("wecom_corpid", corpid);
    rec.set("wecom_agentid", agentid);
    rec.set("wecom_media_id", mediaId);
    // secret 留空 = 用户没改，保留原值（前端不回显明文）
    if (secret) rec.set("wecom_corpsecret", secret);

    try {
        $app.save(rec);
    } catch (err) {
        return e.json(500, { ok: false, error: "保存失败：" + err });
    }

    return e.json(200, { ok: true, hasSecret: !!rec.get("wecom_corpsecret") });
}, $apis.requireAuth());

// ---------- 发送消息 ----------
routerAdd("POST", "/api/zhijian/notify", function (e) {
    var me = e.auth;
    if (!me) return e.json(401, { ok: false, error: "未登录" });

    var info = e.requestInfo();
    var b = (info && info.body) ? info.body : {};
    var title = (b.title === undefined || b.title === null) ? "" : String(b.title).trim();
    var content = (b.content === undefined || b.content === null) ? "" : String(b.content).trim();

    if (!content) return e.json(400, { ok: false, error: "content 不能为空" });

    var rec = null;
    try {
        var list = $app.findAllRecords("app_settings");
        if (list && list.length > 0) rec = list[0];
    } catch (err) {
        rec = null;
    }
    if (!rec) return e.json(400, { ok: false, error: "尚未配置企业微信推送" });

    var corpid = rec.get("wecom_corpid") || "";
    var secret = rec.get("wecom_corpsecret") || "";
    var agentid = rec.get("wecom_agentid") || "";
    var mediaId = rec.get("wecom_media_id") || "";

    if (!corpid || !secret || !agentid) {
        return e.json(400, { ok: false, error: "企业微信配置不完整" });
    }

    // 接收人按用户：默认发给当前登录用户自己的接收人；
    // 可选 body.userId 指定发送对象（仅允许自己或已配对伴侣）。
    var targetUserId = me.id;
    if (b.userId !== undefined && b.userId !== null && String(b.userId).trim() !== "") {
        targetUserId = String(b.userId).trim();
    }
    if (targetUserId !== me.id) {
        var myPartner = me.get("paired_user") || "";
        if (String(myPartner) !== targetUserId) {
            return e.json(403, { ok: false, error: "只能给自己或伴侣发送" });
        }
    }

    var userTouser = "";
    try {
        var targetUs = $app.findFirstRecordByFilter("user_settings", "user = {:uid}", { uid: targetUserId });
        if (targetUs) userTouser = targetUs.getString("wecom_touser");
    } catch (errTouser) {
        userTouser = "";
    }
    // 接收人只取目标用户自己设置的；没设置就提示去设置（不回退到旧的共享值，避免把消息发给别人）
    var touser = userTouser;
    if (!touser) {
        return e.json(400, { ok: false, error: "接收人未设置，请先在「我的 → 消息推送」填写接收人" });
    }

    // 1) 取 access_token
    var tokenRes;
    try {
        tokenRes = $http.send({
            url: "https://qyapi.weixin.qq.com/cgi-bin/gettoken",
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ corpid: corpid, corpsecret: secret }),
            timeout: 10,
        });
    } catch (err) {
        return e.json(502, { ok: false, error: "请求企业微信失败：" + err });
    }

    var tokenJson = tokenRes.json || {};
    var token = tokenJson.access_token || "";
    if (!token) {
        return e.json(502, {
            ok: false,
            error: "获取 access_token 失败：" + (tokenJson.errmsg || ("HTTP " + tokenRes.statusCode)),
        });
    }

    // 2) 组装消息体：有 media_id → mpnews 图文；没有 → text 纯文本
    var sendBody;
    if (mediaId) {
        var esc = String(content)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
        var htmlContent = esc.replace(/\n/g, "<br/>");
        var digestText = content.replace(/\n/g, " ");
        if (digestText.length > 80) digestText = digestText.slice(0, 80) + "…";
        var msgTitle = title || "织间";
        if (msgTitle.length > 40) msgTitle = msgTitle.slice(0, 40) + "…";

        sendBody = {
            touser: touser,
            agentid: Number(agentid),
            msgtype: "mpnews",
            safe: 0,
            mpnews: {
                articles: [
                    {
                        title: msgTitle,
                        thumb_media_id: mediaId,
                        author: "",
                        content_source_url: "",
                        content: htmlContent,
                        digest: digestText,
                    },
                ],
            },
        };
    } else {
        var text = title ? (title + "\n\n" + content) : content;
        sendBody = {
            touser: touser,
            agentid: Number(agentid),
            msgtype: "text",
            text: { content: text },
            safe: 0,
        };
    }

    // 3) 发送
    var sendRes;
    try {
        sendRes = $http.send({
            url: "https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=" + token,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(sendBody),
            timeout: 10,
        });
    } catch (err) {
        return e.json(502, { ok: false, error: "发送请求失败：" + err });
    }

    var sendJson = sendRes.json || {};
    if (sendJson.errcode !== 0) {
        return e.json(502, {
            ok: false,
            error: "发送失败：" + (sendJson.errmsg || ("HTTP " + sendRes.statusCode)),
        });
    }

    return e.json(200, { ok: true, msgtype: mediaId ? "mpnews" : "text" });
}, $apis.requireAuth());
