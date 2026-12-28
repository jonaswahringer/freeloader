"""Draws the three pictures in ../architecture.md:  python3 draw.py  (nothing to install)

GitHub shows SVG files only as images, so each one carries its own colours, for light
and dark mode, and a background. draw.py --html FILE also writes all three to one page.
"""
import argparse
import os
from html import escape as E

HERE=os.path.dirname(os.path.abspath(__file__))
def wrap(s,w,cw):
    out=[];cur=''
    for x in s.split():
        if cur and (len(cur)+1+len(x))*cw>w: out.append(cur);cur=x
        else: cur=(cur+' '+x).strip()
    return out+[cur]
class D:
    def __init__(s,h,label): s.h=h;s.label=label;s.a=[];s.b=[]
    def box(s,x,y,w,h,name,typ,desc='',st='built',shape='box',chips=()):
        c=f'n {st}'
        if shape=='db':
            r=9
            s.b.append(f'<path class="{c}" d="M{x} {y+r}a{w/2} {r} 0 0 1 {w} 0v{h-2*r}a{w/2} {r} 0 0 1 {-w} 0z"/><path class="{c} rim" d="M{x} {y+r}a{w/2} {r} 0 0 0 {w} 0"/>')
        else: s.b.append(f'<rect class="{c}" x="{x}" y="{y}" width="{w}" height="{h}" rx="{h/2 if shape=="person" else 8}"/>')
        L=[('t',l,16) for l in wrap(name,w-16,7.2)]+[('k',l,14) for l in wrap(typ,w-14,5.6)]
        if desc: L+=[('d',l,15) for l in wrap(desc,w-16,6.05)]
        ch=len(chips)*42
        tot=sum(l[2] for l in L); cy=y+(h-ch-tot)/2+(5 if shape=='db' else 0)
        assert tot+ch<=h-6,(name,tot+ch,h)
        for k,l,lh in L:
            s.b.append(f'<text class="{k}" x="{x+w/2}" y="{cy+lh-4:.1f}" text-anchor="middle">{E(l)}</text>'); cy+=lh
        for i,(a,b,cs) in enumerate(chips):
            yy=y+h-ch+i*42-4
            s.b.append(f'<rect class="chip {cs}" x="{x+8}" y="{yy}" width="{w-16}" height="36" rx="5"/><text class="c1" x="{x+w/2}" y="{yy+15}" text-anchor="middle">{E(a)}</text><text class="k" x="{x+w/2}" y="{yy+28}" text-anchor="middle">{E(b)}</text>')
    def bound(s,x,y,w,h,name,typ):
        s.a.append(f'<rect class="bound" x="{x}" y="{y}" width="{w}" height="{h}" rx="10"/><text class="t" x="{x+12}" y="{y+h-23}">{E(name)}</text><text class="k" x="{x+12}" y="{y+h-9}">{E(typ)}</text>')
    def arrow(s,pts,plan=0): s.a.append(f'<polyline class="e{" plan" if plan else ""}" points="{" ".join(f"{a},{b}" for a,b in pts)}"/>')
    def lab(s,x,y,*ls,anchor='start'):
        for i,l in enumerate(ls): s.b.append(f'<text class="{"k" if l[0]=="[" else "l"}" x="{x}" y="{y+i*13}" text-anchor="{anchor}">{E(l)}</text>')
    def head(s,x,y,t): s.b.append(f'<text class="h" x="{x}" y="{y}">{E(t)}</text>')
    def svg(s,css):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 736 {s.h+24}" width="736" height="{s.h+24}" role="img" aria-label="{E(s.label)}"><title>{E(s.label)}</title><style>{css}</style>'
            f'<defs><marker id="m" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z" class="ah"/></marker></defs>'
            f'<rect class="paper" x="-12" y="-12" width="736" height="{s.h+24}"/>'+''.join(s.a+s.b)+'</svg>')
# 1 context
a=D(254,'System context: a reader uses Freeloader, which imports books from files and websites and asks Claude questions')
a.box(261,4,190,56,'Reader','[Person]','On the Mac and the Boox','person','person')
a.arrow([(356,60),(356,130)]); a.lab(364,92,'Reads, takes notes, asks')
a.box(246,130,220,120,'Freeloader','[Software system]','Turns books and web pages into structured reading, with AI explanations and quizzes')
a.box(0,145,156,90,'Books and websites','[External]','PDF, Markdown, HTML','ext')
a.box(556,145,156,90,'Claude Code','[External system]',"Runs on the owner's login",'ext')
a.arrow([(246,190),(156,190)]); a.lab(201,170,'Imports','[file, HTTPS]',anchor='middle')
a.arrow([(466,190),(556,190)]); a.lab(511,170,'Asks','[claude -p]',anchor='middle')
# 2 containers
b=D(752,'Containers: the Swift app in use today, the Boox app, the Mac test app and the AI relay')
b.box(261,2,190,52,'Reader','[Person]','','person','person')
b.bound(0,100,712,522,'Freeloader','[Software system]')
b.head(16,126,'IN USE, WILL BE RETIRED'); b.head(360,126,'NEXT')
b.arrow([(290,54),(290,140)]); b.lab(283,82,'Reads in',anchor='end')
b.arrow([(420,54),(420,140)],1); b.lab(427,82,'Will read in')
b.arrow([(451,28),(610,28),(610,140)]); b.lab(617,82,'Reads in')
b.box(16,140,300,160,'Swift app','[Container: SwiftUI, macOS] · in use','Own importers (PDFKit), reader, notes and quizzes. Starts Claude itself, two at a time. Goes once the new apps can import its library.')
chips=(('core and reader','shared libraries · built','built'),('MuPDF','in a native module · built','built'))
b.box(360,140,156,160,'Mac app','[react-native-macos] · test app','',chips=chips)
b.box(532,140,156,160,'Boox app','[Expo, Android] · built','',chips=chips)
b.box(16,360,134,92,'Chrome extension','[JavaScript] · in use','Reader view for web pages')
b.box(182,360,134,92,'Local library','[SwiftData, files]','Books, notes, wiki',shape='db')
b.arrow([(40,360),(40,300)]); b.lab(47,328,'Hands over a link','[freeloader://]')
b.arrow([(215,300),(215,361)]); b.lab(222,328,'Saves and reads')
b.box(360,360,328,80,'Library on each device','[JSON books, SQLite] · Boox built, Mac planned','Books and positions; later notes and threads',shape='db')
b.arrow([(438,300),(438,361)],1); b.arrow([(610,300),(610,361)]); b.lab(524,334,'Saves and reads',anchor='middle')
b.box(360,506,328,84,'AI relay','[Container: Bun, Mac mini] · built, not in use','Streams answers, puts readers first, stops on disconnect. Listens on 127.0.0.1 only.')
b.arrow([(360,220),(338,220),(338,548),(360,548)],1); b.arrow([(688,220),(702,220),(702,548),(688,548)],1)
b.lab(524,466,'Will ask, and get a streamed answer','[HTTP + server-sent events, over Tailscale]',anchor='middle')
b.arrow([(166,300),(166,684)]); b.lab(174,646,'Starts one process per question','[claude -p]')
b.arrow([(524,590),(524,684)]); b.lab(532,646,'Starts one process','per question [claude -p]')
b.box(116,684,480,62,'Claude Code','[External system]',"Command-line tool, on the owner's login",'ext')
# 3 components
c=D(664,'Components of the shared core: three importers feed one book format; MuPDF sits behind one port; anchors and the AI protocol sit beside it')
c.box(16,2,504,50,'App or script','[Boox app, Mac test app, converter, fidelity scorer · built]','','ext')
c.bound(0,96,536,560,'@freeloader/core','[Library, embedded in each app] · built. Runs in Bun and in Hermes')
for x in(96,270,442): c.arrow([(x,52),(x,120)])
c.lab(104,80,'Passes files, gets a book')
c.box(16,120,160,104,'Markdown importer','[mdast]','Files and folders. HTML inside goes to the HTML importer.')
c.box(190,120,160,104,'HTML importer','[parse5]','Pages and site indexes')
c.box(364,120,156,104,'PDF importer','[TypeScript]','Layout, columns, headings, notes, chapters')
c.arrow([(176,150),(190,150)])
c.box(16,272,334,66,'Outline','[TypeScript]','Splits text into chapters and sections')
c.arrow([(96,224),(96,272)]); c.arrow([(270,224),(270,272)]); c.lab(104,252,'Text blocks')
c.box(16,392,504,84,'Book format v1','[zod, JSON Schema]','Schema and validation. Gives every book stable block ids and a content hash.')
c.arrow([(183,338),(183,392)]); c.lab(191,369,'Draft book')
c.arrow([(442,224),(442,392)]); c.lab(434,312,'Draft book',anchor='end')
c.box(16,524,240,78,'Anchors','[TypeScript]','Find a note again: block id plus text offset')
c.arrow([(136,524),(136,476)]); c.lab(144,504,'Looks up blocks')
c.box(280,524,240,78,'AI protocol','[zod]','Question and answer messages')
c.lab(629,96,'Reads pages','[PdfEngine port]',anchor='middle')
c.arrow([(520,172),(558,172)])
c.box(558,120,154,190,'MuPDF','[one C library] · built','On the computer through mupdf.js. In each app through a native module.')
c.arrow([(558,563),(520,563)]); c.lab(635,514,'Uses messages',anchor='middle')
c.box(558,524,154,78,'AI relay','[Container: Bun] · built')
CSS='''
:root{--fg:#1b1b1b;--mu:#5f5f5f;--bg:#fff;--ac:#2f6f8f;--fill:#d5e2e9;--person:#a8c3d0;--grey:#e6e6e6}
@media (prefers-color-scheme:dark){:root{--fg:#eee;--mu:#a8a8ad;--bg:#0d1117;--ac:#62a9c9;--fill:#1e3540;--person:#31566a;--grey:#262a31}}
svg{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.paper{fill:var(--bg)}.n{stroke-width:1.4}.built{fill:var(--fill);stroke:var(--ac)}.chip.built{fill:var(--bg)}
.ext{fill:var(--grey);stroke:var(--mu)}.person{fill:var(--person);stroke:var(--ac)}.n.rim{fill:none}
.bound{fill:none;stroke:var(--mu);stroke-dasharray:2 4}.e{fill:none;stroke:var(--fg);stroke-opacity:.75;stroke-width:1.3;marker-end:url(#m)}.e.plan{stroke-dasharray:5 4}.ah{fill:var(--fg)}
text{fill:var(--fg)}.t{font-size:13.5px;font-weight:600}.k{font-size:10.5px;fill:var(--mu)}.d{font-size:11.5px}.l{font-size:11px}.c1{font-size:11px;font-weight:600}.h{font-size:11px;font-weight:600;letter-spacing:.06em;fill:var(--mu)}'''
PICTURES={'context':a,'containers':b,'core':c}
for name,picture in PICTURES.items():
    with open(f'{HERE}/{name}.svg','w') as file: file.write(picture.svg(CSS)+'\n')
options=argparse.ArgumentParser(); options.add_argument('--html'); page=options.parse_args().html
if page:
    pictures=''.join(p.svg(CSS) for p in PICTURES.values())
    with open(page,'w') as file: file.write(f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Freeloader architecture</title><style>body{{margin:0 auto;max-width:760px;background:light-dark(#fff,#0d1117);color-scheme:light dark}}svg{{width:100%;height:auto;margin:16px 0}}</style>{pictures}</html>')
