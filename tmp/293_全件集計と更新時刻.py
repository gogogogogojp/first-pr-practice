# 依頼293：Orcaの保存データを読み取り専用で開き、全テーブルの full-access 等の件数と、bots・settings の更新時刻・revision を出す。
import datetime as dt, os, pathlib, sqlite3, sys
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path(os.environ["APPDATA"])/"orca"/"profiles"/"local-default"/"profile-state.db"
con = sqlite3.connect(p.as_uri()+"?mode=ro", uri=True)
jst = dt.timezone(dt.timedelta(hours=9))
words = ("full-access", "fullAccess", "bypassPermissions")
for (t,) in con.execute("select name from sqlite_master where type='table'"):
    cols = [r[1] for r in con.execute(f'pragma table_info("{t}")')]
    for row in con.execute(f'select * from "{t}"'):
        s = " ".join(str(x) for x in row)
        hits = {w: s.count(w) for w in words if s.count(w)}
        if hits:
            key = dict(zip(cols, row)).get("domain", "?")
            print("件数", t, key, hits)
for dom in ("bots", "settings"):
    rev, ts = con.execute("select revision, updated_at from profile_state_documents where domain=?", (dom,)).fetchone()
    print("更新", dom, "revision", rev, dt.datetime.fromtimestamp(ts/1000, jst).strftime("%Y-%m-%d %H:%M:%S"))
