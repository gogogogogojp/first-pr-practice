import os, pathlib, sqlite3
p = pathlib.Path(os.environ["APPDATA"])/"orca"/"profiles"/"local-default"/"profile-state.db"
c = sqlite3.connect(f"file:{p.as_posix()}?mode=ro", uri=True)
for (n,) in c.execute("select name from sqlite_master where type='table'"):
    cols=[r[1] for r in c.execute(f"pragma table_info('{n}')")]
    cnt=c.execute(f"select count(*) from '{n}'").fetchone()[0]
    print(n,cnt,cols)
