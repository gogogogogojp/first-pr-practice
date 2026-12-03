import sys,json
for line in open(sys.argv[1],encoding='utf-8'):
    try:o=json.loads(line)
    except Exception:continue
    m=o.get('message') or {}
    c=m.get('content')
    if isinstance(c,list):
        for b in c:
            t=b.get('type')
            if t=='tool_use':print(o.get('timestamp'),'TOOL',b.get('name'),json.dumps(b.get('input'),ensure_ascii=False)[:250])
            elif t=='tool_result':print(o.get('timestamp'),'RESULT',str(b.get('content'))[:150].replace('\n',' '))
            elif t=='text' and m.get('role')=='assistant':print(o.get('timestamp'),'TEXT',b['text'][:400])
