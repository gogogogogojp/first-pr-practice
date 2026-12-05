import json, sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
f = sys.argv[1]
for i, line in enumerate(open(f, encoding="utf-8")):
    try: o = json.loads(line)
    except Exception: continue
    t = o.get("type"); ts = o.get("timestamp"); pm = o.get("permissionMode")
    msg = o.get("message") or {}
    content = msg.get("content")
    summ = ""
    if isinstance(content, list):
        parts=[]
        for c in content:
            ct=c.get("type")
            if ct=="tool_use": parts.append(f"TOOL_USE {c.get('name')} {json.dumps(c.get('input'),ensure_ascii=False)[:150]}")
            elif ct=="tool_result":
                r=c.get("content"); r = r if isinstance(r,str) else json.dumps(r,ensure_ascii=False)
                parts.append(f"RESULT err={c.get('is_error')} {r[:200]}")
            elif ct=="text": parts.append("TEXT "+c.get("text","")[:150])
        summ=" | ".join(parts)
    elif isinstance(content,str): summ=content[:150]
    extra = {k:o[k] for k in ("subtype","sessionId","cwd","entrypoint") if k in o and i<3}
    print(i, ts, t, f"pm={pm}" if pm else "", extra if extra else "", summ.replace("\n"," "))
