const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=__dirname;
const MIME={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".xml":"application/xml",".json":"application/json",".svg":"image/svg+xml",".ico":"image/x-icon"};
http.createServer((req,res)=>{
  let u=decodeURIComponent((req.url||"/").split("?")[0]);
  if(u==="/"||u==="") u="/index.html";
  const fp=path.join(ROOT,path.normalize(u).replace(/^(\.\.[\/\\])+/,""));
  fs.readFile(fp,(e,d)=>{
    if(e){res.writeHead(404,{"Content-Type":"text/plain"});res.end("Not found");return;}
    res.writeHead(200,{"Content-Type":MIME[path.extname(fp).toLowerCase()]||"application/octet-stream","Cache-Control":"no-store"});
    res.end(d);
  });
}).listen(8080,()=>console.log("pace static server on http://localhost:8080 root="+ROOT));