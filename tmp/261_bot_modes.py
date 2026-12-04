import json, os, pathlib, sqlite3, sys
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path(os.environ["APPDATA"])/"orca"/"profiles"/"local-default"/"profile-state.db"
con = sqlite3.connect(p.as_uri()+"?mode=ro", uri=True)
row = con.execute("select payload from profile_state_documents where domain='bots'").fetchone()
for b in json.loads(row[0]):
    print(b.get("name"), b.get("agent"), b.get("permissionMode"), sorted(k for k in b if "perm" in k.lower() or "approv" in k.lower() or "sandbox" in k.lower()))
s = con.execute("select payload from profile_state_documents where domain='settings'").fetchone()
if s:
    d = json.loads(s[0])
    def walk(o, path=""):
        if isinstance(o, dict):
            for k,v in o.items():
                kp = f"{path}.{k}"
                if any(w in k.lower() for w in ("perm","approv","sandbox","bypass","fullaccess")):
                    print("settings", kp, "=", v if not isinstance(v,(dict,list)) else json.dumps(v)[:200])
                walk(v, kp)
    walk(d)
