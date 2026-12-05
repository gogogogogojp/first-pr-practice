import json, sqlite3, sys, pathlib
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path(sys.argv[1])
con = sqlite3.connect(p.as_uri()+"?mode=ro", uri=True)
row = con.execute("select payload from profile_state_documents where domain='bots'").fetchone()
print(p.name[:40], [(b.get("name"), b.get("permissionMode")) for b in json.loads(row[0])])
