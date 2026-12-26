// 织间 zhijian —— 纪念日 / 生日 微信提醒
//
// 每分钟扫一次，只在「当前北京时间 == 记录设置的 notify_time」时推送（默认 09:00）。
// 逻辑：
//   1. 找出 notify_enabled = true 的纪念日 / 生日
//   2. 计算下一次纪念日（公历直接算；农历用内置 1900-2100 农历表换算）
//   3. 距下一次 <= notify_days_before（1~365 天任意）且 >= 0 时，每天到点都提醒，直到当天
//   4. 提醒时刻为记录自己的 notify_time（HH:mm，空则 09:00，北京时间）
//   5. notify_target：self = 记录创建者；both = 创建者 + 已配对伴侣
//   6. 从各自 user_settings.wecom_touser 取接收人，用 app_settings 共用配置调企业微信发送
//   7. 按天去重：notify_last_sent 记 `${公历日期}|${今天}`，同一天只发一次，次日再发
//   8. 同一分钟命中多条时，按接收人合并成一条消息发送（每人一条，行首「· 」）
//
// 注意：v0.40 handler 内顶层函数不可见，所有辅助函数必须内联在 cron 回调里。

cronAdd("anniversary_reminders", "* * * * *", function () {
    try {
        function pad(n) {
            return n < 10 ? "0" + n : "" + n;
        }

        // 北京时间（不依赖服务器时区）
        var bjNow = new Date(Date.now() + 8 * 3600 * 1000);
        var currentTime = pad(bjNow.getUTCHours()) + ":" + pad(bjNow.getUTCMinutes());

        // 以 UTC 天序号做日期差，避免时区 / 夏令时干扰
        function dayNumber(y, m, d) {
            return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
        }

        function ymdFromDayNumber(n) {
            var d = new Date(n * 86400000);
            return (
                d.getUTCFullYear() +
                "-" +
                pad(d.getUTCMonth() + 1) +
                "-" +
                pad(d.getUTCDate())
            );
        }

        // ---------- 农历换算（1900-2100）----------
        var LUNAR_INFO = [
            0x4bd8, 0x4ae0, 0xa570, 0x54d5, 0xd260, 0xd950, 0x16554, 0x56a0, 0x9ad0, 0x55d2,
            0x4ae0, 0xa5b6, 0xa4d0, 0xd250, 0x1d255, 0xb540, 0xd6a0, 0xada2, 0x95b0, 0x14977,
            0x4970, 0xa4b0, 0xb4b5, 0x6a50, 0x6d40, 0x1ab54, 0x2b60, 0x9570, 0x52f2, 0x4970,
            0x6566, 0xd4a0, 0xea50, 0x16a95, 0x5ad0, 0x2b60, 0x186e3, 0x92e0, 0x1c8d7, 0xc950,
            0xd4a0, 0x1d8a6, 0xb550, 0x56a0, 0x1a5b4, 0x25d0, 0x92d0, 0xd2b2, 0xa950, 0xb557,
            0x6ca0, 0xb550, 0x15355, 0x4da0, 0xa5b0, 0x14573, 0x52b0, 0xa9a8, 0xe950, 0x6aa0,
            0xaea6, 0xab50, 0x4b60, 0xaae4, 0xa570, 0x5260, 0xf263, 0xd950, 0x5b57, 0x56a0,
            0x96d0, 0x4dd5, 0x4ad0, 0xa4d0, 0xd4d4, 0xd250, 0xd558, 0xb540, 0xb6a0, 0x195a6,
            0x95b0, 0x49b0, 0xa974, 0xa4b0, 0xb27a, 0x6a50, 0x6d40, 0xaf46, 0xab60, 0x9570,
            0x4af5, 0x4970, 0x64b0, 0x74a3, 0xea50, 0x6b58, 0x5ac0, 0xab60, 0x96d5, 0x92e0,
            0xc960, 0xd954, 0xd4a0, 0xda50, 0x7552, 0x56a0, 0xabb7, 0x25d0, 0x92d0, 0xcab5,
            0xa950, 0xb4a0, 0xbaa4, 0xad50, 0x55d9, 0x4ba0, 0xa5b0, 0x15176, 0x52b0, 0xa930,
            0x7954, 0x6aa0, 0xad50, 0x5b52, 0x4b60, 0xa6e6, 0xa4e0, 0xd260, 0xea65, 0xd530,
            0x5aa0, 0x76a3, 0x96d0, 0x4afb, 0x4ad0, 0xa4d0, 0x1d0b6, 0xd250, 0xd520, 0xdd45,
            0xb5a0, 0x56d0, 0x55b2, 0x49b0, 0xa577, 0xa4b0, 0xaa50, 0x1b255, 0x6d20, 0xada0,
            0x14b63, 0x9370, 0x49f8, 0x4970, 0x64b0, 0x168a6, 0xea50, 0x6b20, 0x1a6c4, 0xaae0,
            0x92e0, 0xd2e3, 0xc960, 0xd557, 0xd4a0, 0xda50, 0x5d55, 0x56a0, 0xa6d0, 0x55d4,
            0x52d0, 0xa9b8, 0xa950, 0xb4a0, 0xb6a6, 0xad50, 0x55a0, 0xaba4, 0xa5b0, 0x52b0,
            0xb273, 0x6930, 0x7337, 0x6aa0, 0xad50, 0x14b55, 0x4b60, 0xa570, 0x54e4, 0xd160,
            0xe968, 0xd520, 0xdaa0, 0x16aa6, 0x56d0, 0x4ae0, 0xa9d4, 0xa2d0, 0xd150, 0xf252,
            0xd520,
        ];

        function lLeapMonth(y) {
            return LUNAR_INFO[y - 1900] & 0xf;
        }

        function lLeapDays(y) {
            if (!lLeapMonth(y)) return 0;
            return LUNAR_INFO[y - 1900] & 0x10000 ? 30 : 29;
        }

        function lMonthDays(y, m) {
            return LUNAR_INFO[y - 1900] & (0x10000 >> m) ? 30 : 29;
        }

        function lYearDays(y) {
            var sum = 348;
            for (var i = 0x8000; i > 0x8; i >>= 1) {
                sum += LUNAR_INFO[y - 1900] & i ? 1 : 0;
            }
            return sum + lLeapDays(y);
        }

        function lunarToDayNumber(y, m, d) {
            if (y < 1900 || y > 2100) return null;
            if (m < 1 || m > 12 || d < 1) return null;
            if (d > lMonthDays(y, m)) return null;
            var offset = 0;
            for (var i = 1900; i < y; i++) offset += lYearDays(i);
            for (var j = 1; j < m; j++) {
                offset += lMonthDays(y, j);
                if (lLeapMonth(y) === j) offset += lLeapDays(y);
            }
            offset += d - 1;
            return dayNumber(1900, 1, 31) + offset;
        }

        function nextOccurrence(dateStr, isLunar, nowY, todayDayNum) {
            var parts = String(dateStr || "").slice(0, 10).split("-");
            var oy = Number(parts[0]);
            var om = Number(parts[1]);
            var od = Number(parts[2]);
            if (!oy || !om || !od) return null;

            if (isLunar) {
                var best = null;
                for (var ly = nowY - 1; ly <= nowY + 2; ly++) {
                    var num = lunarToDayNumber(ly, om, od);
                    if (num === null) continue;
                    var diff = num - todayDayNum;
                    if (diff >= 0 && (best === null || diff < best.daysUntil)) {
                        best = {
                            solarDate: ymdFromDayNumber(num),
                            daysUntil: diff,
                            years: Math.max(ly - oy, 0),
                        };
                    }
                }
                if (best) return best;
                // 农历换算失败则按公历兜底
            }

            var targetYear = nowY;
            var dayNum = dayNumber(nowY, om, od);
            if (dayNum < todayDayNum) {
                targetYear = nowY + 1;
                dayNum = dayNumber(targetYear, om, od);
            }
            return {
                solarDate: ymdFromDayNumber(dayNum),
                daysUntil: dayNum - todayDayNum,
                years: Math.max(targetYear - oy, 0),
            };
        }

        // ---------- 共用配置 ----------
        var appRec = null;
        try {
            var cfgList = $app.findAllRecords("app_settings");
            if (cfgList && cfgList.length > 0) appRec = cfgList[0];
        } catch (errCfg) {
            appRec = null;
        }
        if (!appRec) return;

        var corpid = appRec.get("wecom_corpid") || "";
        var secret = appRec.get("wecom_corpsecret") || "";
        var agentid = appRec.get("wecom_agentid") || "";
        var mediaId = appRec.get("wecom_media_id") || "";
        if (!corpid || !secret || !agentid) return;

        var cachedToken = "";
        function getToken() {
            if (cachedToken) return cachedToken;
            var res = $http.send({
                url: "https://qyapi.weixin.qq.com/cgi-bin/gettoken",
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ corpid: corpid, corpsecret: secret }),
                timeout: 10,
            });
            var j = res.json || {};
            cachedToken = j.access_token || "";
            if (!cachedToken) {
                console.log("[anniversary_reminder] 获取 token 失败: " + (j.errmsg || res.statusCode));
            }
            return cachedToken;
        }

        function receiverOf(userId) {
            if (!userId) return "";
            try {
                var us = $app.findFirstRecordByFilter(
                    "user_settings",
                    "user = {:uid}",
                    { uid: userId }
                );
                if (us) return String(us.getString("wecom_touser") || "").trim();
            } catch (errUs) {
                return "";
            }
            return "";
        }

        function sendWecom(touser, title, content) {
            var token = getToken();
            if (!token) return { ok: false, error: "无法获取 access_token" };

            var sendBody;
            if (mediaId) {
                var esc = String(content)
                    .replace(/&/g, "&amp;")
                    .replace(/</g, "&lt;")
                    .replace(/>/g, "&gt;");
                var htmlContent = esc.replace(/\n/g, "<br/>");
                var digestText = content.replace(/\n/g, " ");
                if (digestText.length > 80) digestText = digestText.slice(0, 80) + "…";
                var msgTitle = title;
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
                sendBody = {
                    touser: touser,
                    agentid: Number(agentid),
                    msgtype: "text",
                    text: { content: title + "\n\n" + content },
                    safe: 0,
                };
            }

            var sendRes = $http.send({
                url: "https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=" + token,
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(sendBody),
                timeout: 10,
            });
            var sj = sendRes.json || {};
            if (sj.errcode !== 0) {
                return { ok: false, error: sj.errmsg || "HTTP " + sendRes.statusCode };
            }
            return { ok: true };
        }

        // ---------- 扫描记录 ----------
        var nowY = bjNow.getUTCFullYear();
        var todayNum = dayNumber(
            nowY,
            bjNow.getUTCMonth() + 1,
            bjNow.getUTCDate()
        );

        var records = [];
        try {
            records = $app.findRecordsByFilter(
                "anniversaries",
                "notify_enabled = true",
                "",
                0,
                0
            );
        } catch (errFind) {
            console.log("[anniversary_reminder] 查询失败: " + String(errFind));
            return;
        }

        var todayYmd = ymdFromDayNumber(todayNum);

        // 先把同一时刻命中的记录收集起来，再按「接收人」合并成一条消息
        var pending = [];
        var userBuckets = {};
        var userOrder = [];
        var receiverCache = {};

        function receiverCached(uid) {
            var cacheKey = "u:" + uid;
            if (Object.prototype.hasOwnProperty.call(receiverCache, cacheKey)) {
                return receiverCache[cacheKey];
            }
            var val = receiverOf(uid);
            receiverCache[cacheKey] = val;
            return val;
        }

        for (var i = 0; i < records.length; i++) {
            var rec = records[i];
            try {
                // 先看提醒时刻是否命中当前分钟（未设置默认 09:00）
                var recTime = rec.getString("notify_time") || "09:00";
                if (recTime !== currentTime) continue;

                var daysBefore = Number(rec.get("notify_days_before") || 7);
                if (isNaN(daysBefore) || daysBefore < 1 || daysBefore > 365) continue;
                daysBefore = Math.round(daysBefore);

                var occ = nextOccurrence(
                    rec.getString("date"),
                    rec.getBool("is_lunar"),
                    nowY,
                    todayNum
                );
                if (
                    !occ ||
                    occ.daysUntil < 0 ||
                    occ.daysUntil > daysBefore
                ) {
                    continue;
                }

                // 每天只发一次：key = 本次纪念日公历日期 | 今天（北京时间）
                var sentKey = occ.solarDate + "|" + todayYmd;
                if (rec.getString("notify_last_sent") === sentKey) continue;

                var ownerId = rec.getString("user");
                if (!ownerId) continue;

                var isBirthday = rec.getString("kind") === "birthday";
                var name = rec.getString("name");
                var target = rec.getString("notify_target") || "self";

                // 组装目标用户（去重）
                var userIds = [ownerId];
                if (target === "both") {
                    try {
                        var owner = $app.findRecordById("users", ownerId);
                        var partnerId = owner.getString("paired_user") || "";
                        if (partnerId && partnerId !== ownerId) {
                            var existsUid = false;
                            for (var x = 0; x < userIds.length; x++) {
                                if (userIds[x] === partnerId) existsUid = true;
                            }
                            if (!existsUid) userIds.push(partnerId);
                        }
                    } catch (errOwner) {
                        // 找不到创建者就只发创建者
                    }
                }

                var label;
                if (isBirthday) {
                    label = occ.years > 0 ? name + occ.years + "岁生日" : name + "生日";
                } else {
                    label = occ.years > 0 ? name + occ.years + "周年纪念日" : name + "纪念日";
                }
                var line =
                    occ.daysUntil === 0
                        ? "今天是" + label
                        : "距离" + label + "还有" + occ.daysUntil + "天";

                pending.push({
                    rec: rec,
                    sentKey: sentKey,
                    userIds: userIds,
                    name: name,
                    daysUntil: occ.daysUntil,
                });

                // 把这一行放进每个目标用户的待发桶里
                for (var u = 0; u < userIds.length; u++) {
                    var uid = userIds[u];
                    var bk = "u:" + uid;
                    if (!userBuckets[bk]) {
                        userBuckets[bk] = {
                            userId: uid,
                            lines: [],
                            allBirthday: true,
                        };
                        userOrder.push(bk);
                    }
                    var bucket = userBuckets[bk];
                    if (bucket.lines.indexOf(line) === -1) bucket.lines.push(line);
                    if (!isBirthday) bucket.allBirthday = false;
                }
            } catch (errOne) {
                console.log("[anniversary_reminder] 收集记录异常: " + String(errOne));
            }
        }

        if (pending.length === 0) return;

        // 每个接收人只发一条合并消息
        var sendResults = {};
        for (var oi = 0; oi < userOrder.length; oi++) {
            var bkey = userOrder[oi];
            var ub = userBuckets[bkey];
            var receiver = receiverCached(ub.userId);
            if (!receiver) {
                console.log(
                    "[anniversary_reminder] 跳过用户 " +
                        ub.userId +
                        "：未设置接收人（待发 " +
                        ub.lines.length +
                        " 条）"
                );
                sendResults[bkey] = false;
                continue;
            }

            var title = ub.allBirthday ? "织间 · 生日提醒" : "织间 · 纪念日提醒";
            var content =
                ub.lines.length > 1
                    ? "· " + ub.lines.join("\n· ")
                    : ub.lines[0];

            var result = sendWecom(receiver, title, content);
            if (result.ok) {
                sendResults[bkey] = true;
                console.log(
                    "[anniversary_reminder] 已发送合并提醒给用户 " +
                        ub.userId +
                        "（" +
                        ub.lines.length +
                        " 条）"
                );
            } else {
                sendResults[bkey] = false;
                console.log(
                    "[anniversary_reminder] 发送失败给用户 " +
                        ub.userId +
                        ": " +
                        result.error
                );
            }
        }

        // 标记各记录今天已发送（凡是该记录有配置接收人的目标用户都发送成功）
        for (var pi = 0; pi < pending.length; pi++) {
            try {
                var p = pending[pi];
                var configured = [];
                for (var pu = 0; pu < p.userIds.length; pu++) {
                    var puk = "u:" + p.userIds[pu];
                    if (receiverCached(p.userIds[pu])) configured.push(puk);
                }
                if (configured.length === 0) continue;

                var allOk = true;
                for (var c = 0; c < configured.length; c++) {
                    if (sendResults[configured[c]] !== true) {
                        allOk = false;
                        break;
                    }
                }
                if (allOk) {
                    p.rec.set("notify_last_sent", p.sentKey);
                    $app.save(p.rec);
                }
            } catch (errMark) {
                console.log("[anniversary_reminder] 标记已发送异常: " + String(errMark));
            }
        }
    } catch (errAll) {
        console.log("[anniversary_reminder] 异常: " + String(errAll));
    }
});
