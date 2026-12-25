# Runs the published app in real WebKit with a moving picture as the camera, and watches memory.
import sys,subprocess,threading,http.server,functools
from playwright.sync_api import sync_playwright
class H(http.server.SimpleHTTPRequestHandler):
  def log_message(s,*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1",5201),functools.partial(H,directory="diag")).serve_forever,daemon=True).start()
def mem():
  t={}
  for l in subprocess.run(["ps","-axo","rss=,comm="],capture_output=True,text=True).stdout.splitlines():
    a,n=l.strip().split(None,1)
    if "WebKit" in n or "WPE" in n: k=n.split("/")[-1][-28:]; t[k]=max(t.get(k,0),int(a)//1024)
  return t
CAM="""navigator.mediaDevices||Object.defineProperty(navigator,'mediaDevices',{value:{}});
navigator.mediaDevices.enumerateDevices=async()=>[];
navigator.mediaDevices.getUserMedia=async c=>{window.asked=JSON.stringify(c);const w=c.video.width.ideal,h=c.video.height.ideal,k=document.createElement('canvas');k.width=w;k.height=h;const g=k.getContext('2d');let i=0;setInterval(()=>{i++;g.fillStyle='#543';g.fillRect(0,0,w,h);g.fillStyle='#ac9';for(let j=0;j<6;j++)g.fillRect(100+j*90+Math.sin(i/9+j)*40,150+j*70,500,210)},33);return k.captureStream(30)};"""
with sync_playwright() as p:
  for v in ("old","new"):
    b=p.webkit.launch();c=b.new_context(**p.devices["iPhone 15"]);c.add_init_script(CAM);g=c.new_page()
    g.on("pageerror",lambda e:print("E",str(e)[:200]));g.on("console",lambda m:print("C",m.text[:200]) if m.type=="error" else None);crashed=[]
    g.on("crash",lambda *_:(crashed.append(1),print("CRASHED")))
    try:
      g.goto(f"http://127.0.0.1:5201/{v}/");g.wait_for_selector(".controls .main",timeout=30000);g.wait_for_timeout(8000)
      print(v,"status",g.inner_text(".status"),"isolated",g.evaluate("crossOriginIsolated"),"gpu",g.evaluate("'gpu' in navigator"),"idle",mem(),flush=True)
      g.click(".controls .main:last-child")
      for i in range(9):
        g.wait_for_timeout(15000);print(v,(i+1)*15,"s",mem(),g.inner_text(".status"),flush=True)
      g.click("text=Settings");print(v,g.inner_text(".foot")[-70:],g.evaluate("window.asked"),flush=True)
    except Exception as e: print(v,"STOPPED",str(e)[:300],mem())
    b.close()
