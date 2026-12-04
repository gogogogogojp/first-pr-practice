import json, os, pathlib, sqlite3, sys, re
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path(os.environ["APPDATA"])/"orca"/"profiles"/"local-default"/"profile-state.db"
con = sqlite3.connect(p.as_uri()+"?mode=ro", uri=True)
for dom, payload in con.execute("select domain, payload from profile_state_documents"):
    hits = re.findall(r'"([A-Za-z]*(?:[Pp]ermission|[Aa]pproval|[Ss]andbox)[A-Za-z]*)"\s*:\s*("?[^,"}]*"?)', payload)
    if hits:
        from collections import Counter
        print(dom, Counter(hits).most_common(12))
