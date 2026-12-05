import json,sys
d=json.load(open('tmp/300/search.json',encoding='utf-8'))
for h in d['result']['hits']:
    t=h['title']
    if '依頼300' not in t: continue
    fp=h['source']['filePath']
    texts=[];perms=set();appr=0;first=last=None
    for line in open(fp,encoding='utf-8'):
        try:o=json.loads(line)
        except:continue
        ts=o.get('timestamp')
        if ts: first=first or ts; last=ts
        if o.get('permissionMode'): perms.add(o['permissionMode'])
        s=json.dumps(o,ensure_ascii=False)
        if 'approval' in s.lower() and ('request' in s.lower()): appr+=1
        if o.get('type')=='assistant':
            for c in o.get('message',{}).get('content',[]):
                if isinstance(c,dict) and c.get('type')=='text': texts.append(c['text'])
        if o.get('type')=='response_item':
            p=o.get('payload',{})
            if p.get('role')=='assistant':
                for c in p.get('content',[]):
                    if c.get('type')=='output_text': texts.append(c['text'])
    print('=====',t,'|',first,'->',last,'| perm',perms,'| approval-ish',appr)
    print((texts[-1] if texts else '')[:900])
