import sys
d = sys.argv[1]
exp = "日本語"
for name in ("bom.txt", "nobom.txt"):
    for enc in ("utf-8", "utf-8-sig"):
        s = open(d + "/" + name, encoding=enc).read().rstrip("\r\n")
        print(f"{name} {enc} match={s == exp}")
