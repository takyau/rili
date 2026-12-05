# 日历工房 (rili)

Online calendar maker, live at https://theubai.cn/rili/. Static site with no dependencies.

## Code layout
- `js/layout.js`: renders every page as SVG, for both preview and export
- `js/print.js`: produces CMYK PDFs with bleed and crop marks
- `js/art.js`: draws the ink-wash artwork
- `js/app.js`: editor, cloud sync, account panel
- `server/rili_api.py`: cloud-save service

## Release
- Release: `sh tools/deploy-aliyun.sh` (runs `tools/verify.mjs` first). Rollback goes back one version.
- Needs the SSH host alias `ubai-aliyun` pointing at the Alibaba Cloud server.
- **After changing front-end files**: bump the `?v=` number in `index.html` and `sw.js` together with the `CACHE` name in `sw.js` (`rili-vNN`).

## Backups
- Daily at 03:30 the server runs `/srv/rili-api/backup.sh` (from `server/backup.sh`, installed by `/etc/cron.d/rili-backup`). It writes `/var/backups/rili/rili-YYYYMMDD.tar.gz`, keeps 14 days, and logs to `backup.log`. The restore command is in the script header.
- Off-site copy: after each backup, `server/oss_put.py` uploads it to Alibaba Cloud OSS bucket `ubai-rili-backup` (cn-hangzhou, private, internal endpoint) as `rili/rili-YYYYMMDD.tar.gz`, if `/etc/rili/oss.json` exists. No keys on the server: it uses the ECS instance's RAM role `UBAI-Mood-DirectMail` (shared with Mood's mail; an instance can carry only one role), which was given the custom policy `rili-backup-write` (`oss:PutObject` on `ubai-rili-backup/rili/*` only, so it cannot read or delete). Results are in `backup.log`. **If someone swaps the instance's RAM role, off-site backup stops; re-add `rili-backup-write` to the new role.**
- Bucket lifecycle rule `rili-keep-180d` deletes `rili/` objects 180 days after upload.
- Failure alert: if the local backup or the OSS upload fails, `server/alert.py` emails the owner through Mood's DirectMail sender (`no-reply@mail.theubai.cn`, same RAM role). Recipient is in `/etc/rili/alert.json` (not in the repo). No email means backups are fine.

## Account service
- Registration, login and accounts use the shared UBAI account service in GitHub `takyau/ubai-home` (source in `account/source/`, locally at `~/Projects/ubai-home`).
- Release it with `bash account/deploy/deploy.sh` (commit first). Release the homepage with `bash deploy/deploy.sh prod`.

## Membership
- Photo storage per account: members 2 GB, free 400 MB (`MAX_TOTAL_PRO` / `MAX_TOTAL` in `server/rili_api.py`, checked on upload and when accepting a gift). An expired member over 400 MB keeps everything but can't add photos.
- Paid feature so far: removing or replacing the credit line 「日历工房 · UBAI 构建部 × 飞脚制作部」. It prints once per page, at the left end of the legend row on month pages (and the year poster); never on the cover or on duplex backs. Free users always get it.
- Member list lives on the server at `/var/lib/rili/members.json`, managed with `sh tools/member.sh list | add <账号编号> <YYYY-MM-DD> <备注> | del <账号编号>`. Changes apply immediately, no restart.
- Users see their 账号编号 in the dialog that opens when a free user taps 「不印 / 我的署名」.
- Online purchase: WeChat Pay desktop QR (Native, APIv3), 99 元 / year, auto-extends `members.json` by one year. Code in `server/wxpay.py` (signing via system `openssl`, no pip packages). Shares UBAI Chat's merchant account; credentials at `/etc/rili/wechatpay.json` (owner `rili`, mode 600). Orders in `/var/lib/rili/orders/`, ledger `orders/log.txt`. To test with real money, add a systemd drop-in `Environment=RILI_PAY_TEST_UIDS=<uid>` (those accounts pay 0.01 元) and remove it afterwards. Refunds are not automated.

## Server-only change
- rili was added to the WeChat signature allowlist in the Mood service (`/opt/ubai-mood.release-20260930004027/server.mjs`). This change is not in any repo. **If the WeChat share card breaks after a Mood release, check this first.**

## Design rules (required)
- All interface text, on desktop and mobile, is **at least 17px**. Calendar pages follow the print size of each paper and can be zoomed on the canvas.
- **Never use black backgrounds** (the owner considers black unlucky). Use UBAI wine red `#7b1a2c` / `#5e1222` / `#4a0d1a` with champagne gold.
- Browser tab icon: the UBAI black-and-silver brushed U. WeChat share card: the gold 「历」 image `img/share-li.jpg`.
- Co-branding: UBAI 构建部 × UBAI 飞脚制作部, using the official logos.
