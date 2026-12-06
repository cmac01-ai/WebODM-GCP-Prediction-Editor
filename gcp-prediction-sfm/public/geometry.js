/* Client-side OpenSfM projection and ENU alignment. No exported XYZ coordinates are modified.
 * WGS 84 / UTM: EPSG:32601-32660 (zones 1N-60N) and EPSG:32701-32760 (1S-60S).
 * Geographic WGS 84: EPSG:4326/4979 (input X=longitude, Y=latitude).
 * Also keeps SIRGAS 2000 UTM 17N-21N, 17S-25S support (EPSG:31965-31969, 31977-31985).
 * SIRGAS 2000 uses a close WGS84 ellipsoid approximation: this is not a datum transformation.
 * Heights must be compatible with OpenSfM reference_lla and any vertical offsets.
 */
(function(root, factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.GCPGeometry=api;})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  function tr(key){return typeof window!=='undefined'&&window.GCPI18n?window.GCPI18n.t(key):key;}
  var rad=Math.PI/180, a=6378137, invF=298.257223563, f=1/invF, e2=f*(2-f);
  function finite3(p){return p.every(Number.isFinite);}
  function normalizeEpsg(crs){
    var s=String(crs===undefined||crs===null?'':crs).trim();
    // Supported CRS identifiers: 32723, EPSG:32723, EPSG::32723,
    // urn:ogc:def:crs:EPSG::32723 and https://www.opengis.net/def/crs/EPSG/0/32723.
    var m=s.match(/^(?:EPSG\s*:\s*|EPSG\s*::\s*)?(\d{4,5})$/i) ||
      s.match(/^urn:ogc:def:crs:EPSG:(?:\d+(?:\.\d+)?)?:(\d{4,5})$/i) ||
      s.match(/^https?:\/\/(?:www\.)?opengis\.net\/def\/crs\/EPSG\/\d+\/(\d{4,5})\/?$/i);
    if(!m)throw Error(tr('SRC inválido: ')+s+tr('. Informe um EPSG, por exemplo EPSG:32723 (UTM 23S).'));
    return Number(m[1]);
  }
  function crsInfo(crs){
    var eps=normalizeEpsg(crs);
    if(eps===4326||eps===4979)return {epsg:eps,kind:'geographic',datum:'WGS84'};
    if(eps>=32601&&eps<=32660)return {epsg:eps,kind:'utm',datum:'WGS84',zone:eps-32600,south:false};
    if(eps>=32701&&eps<=32760)return {epsg:eps,kind:'utm',datum:'WGS84',zone:eps-32700,south:true};
    if(eps>=31965&&eps<=31969)return {epsg:eps,kind:'utm',datum:'SIRGAS2000',zone:eps-31948,south:false};
    if(eps>=31977&&eps<=31985)return {epsg:eps,kind:'utm',datum:'SIRGAS2000',zone:eps-31960,south:true};
    throw Error('EPSG:'+eps+tr(' não suportado pela predição. WGS84 UTM: EPSG:32601–32660 (N) ou EPSG:32701–32760 (S); geográficas: EPSG:4326.'));
  }
  function utmToLla(E,N,zone,south){
    if(!Number.isInteger(zone)||zone<1||zone>60)throw Error(tr('Zona UTM inválida: ')+zone);
    if(!Number.isFinite(E)||!Number.isFinite(N))throw Error(tr('Coordenadas UTM não numéricas.'));
    // The broad range catches wrong units / reversed XY while preserving valid
    // near-zone-border points. Projection UTM valid latitudes: 80S to 84N.
    if(E<100000||E>900000||N<0||N>10000000)
      throw Error(tr('Coordenadas UTM fora da faixa usual (E 100000–900000 m; N 0–10000000 m). Confira X/Y, unidade e hemisfério.'));
    var k0=.9996, ep=e2/(1-e2), x=E-500000, y=N-(south?10000000:0), M=y/k0;
    var mu=M/(a*(1-e2/4-3*e2*e2/64-5*e2*e2*e2/256));
    var e1=(1-Math.sqrt(1-e2))/(1+Math.sqrt(1-e2));
    var fp=mu+(3*e1/2-27*Math.pow(e1,3)/32)*Math.sin(2*mu)+(21*e1*e1/16-55*Math.pow(e1,4)/32)*Math.sin(4*mu)+(151*Math.pow(e1,3)/96)*Math.sin(6*mu)+(1097*Math.pow(e1,4)/512)*Math.sin(8*mu);
    var sin=Math.sin(fp), cos=Math.cos(fp), t=Math.tan(fp), C=ep*cos*cos, T=t*t;
    var n1=a/Math.sqrt(1-e2*sin*sin), r1=a*(1-e2)/Math.pow(1-e2*sin*sin,1.5), D=x/(n1*k0);
    var lat=fp-(n1*t/r1)*(D*D/2-(5+3*T+10*C-4*C*C-9*ep)*Math.pow(D,4)/24+(61+90*T+298*C+45*T*T-252*ep-3*C*C)*Math.pow(D,6)/720);
    var lon=(zone*6-183)*rad+(D-(1+2*T+C)*Math.pow(D,3)/6+(5-2*C+28*T-3*C*C+8*ep+24*T*T)*Math.pow(D,5)/120)/cos;
    var result=[lon/rad,lat/rad];
    if(!result.every(Number.isFinite)||result[1]<-80.01||result[1]>84.01||
      (south&&result[1]>0.01)||(!south&&result[1]<-0.01))
      throw Error(tr('UTM fora dos limites do hemisfério/zona. Confira o código EPSG e as coordenadas.'));
    return result;
  }
  function crsToLla(x,y,crs){
    var info=crsInfo(crs), xx=Number(x), yy=Number(y);
    if(!Number.isFinite(xx)||!Number.isFinite(yy))throw Error(tr('Coordenadas X/Y inválidas para ')+crs+'.');
    if(info.kind==='utm')return utmToLla(xx,yy,info.zone,info.south);
    if(xx< -180||xx>180||yy< -90||yy>90)
      throw Error(tr('Longitude/latitude fora dos limites (EPSG:4326 usa X=longitude, Y=latitude, em graus).'));
    return [xx,yy];
  }
  function ecef(lon,lat,h){var l=lon*rad,p=lat*rad,c=Math.cos(p),s=Math.sin(p),N=a/Math.sqrt(1-e2*s*s);return [(N+h)*c*Math.cos(l),(N+h)*c*Math.sin(l),(N*(1-e2)+h)*s];}
  function groundToEnu(point,crs,origin,verticalOffset){
    var ll=crsToLla(point.x,point.y,crs), xyz=ecef(ll[0],ll[1],Number(point.z)+Number(verticalOffset||0));
    var ref=ecef(+origin.longitude,+origin.latitude,+origin.altitude||0), dx=xyz.map(function(v,i){return v-ref[i];});
    var lo=origin.longitude*rad,la=origin.latitude*rad,sl=Math.sin(lo),cl=Math.cos(lo),sp=Math.sin(la),cp=Math.cos(la);
    var p=[-sl*dx[0]+cl*dx[1], -sp*cl*dx[0]-sp*sl*dx[1]+cp*dx[2], cp*cl*dx[0]+cp*sl*dx[1]+sp*dx[2]];
    if(!finite3(p))throw Error(tr('Coordenadas inválidas para conversão ENU.'));return p;
  }
  function rodrigues(v){var t=Math.hypot(v[0],v[1],v[2]);if(t<1e-12)return [[1,-v[2],v[1]],[v[2],1,-v[0]],[-v[1],v[0],1]];
    var x=v[0]/t,y=v[1]/t,z=v[2]/t,c=Math.cos(t),s=Math.sin(t),u=1-c;
    return [[c+x*x*u,x*y*u-z*s,x*z*u+y*s],[y*x*u+z*s,c+y*y*u,y*z*u-x*s],[z*x*u-y*s,z*y*u+x*s,c+z*z*u]];
  }
  function project(enu,shot,cam,t){
    t=t||[0,0,0];var R=shot.__rotationMatrix||(shot.__rotationMatrix=rodrigues(shot.rotation)),P=enu.map(function(v,i){return v+t[i];});
    var q=[0,1,2].map(function(i){return R[i][0]*P[0]+R[i][1]*P[1]+R[i][2]*P[2]+shot.translation[i];});
    if(q[2]<=1e-6||!finite3(q))return null;var x=q[0]/q[2],y=q[1]/q[2],r2=x*x+y*y,un,vn;
    if(cam.projection_type==='brown'){
      var k1=+cam.k1||0,k2=+cam.k2||0,k3=+cam.k3||0,p1=+cam.p1||0,p2=+cam.p2||0,dr=1+k1*r2+k2*r2*r2+k3*r2*r2*r2;
      un=(+cam.focal_x)*(x*dr+2*p1*x*y+p2*(r2+2*x*x))+(+cam.c_x||0);
      vn=(+cam.focal_y)*(y*dr+2*p2*x*y+p1*(r2+2*y*y))+(+cam.c_y||0);
    }else if(cam.projection_type==='perspective'){
      var dist=1+(+cam.k1||0)*r2+(+cam.k2||0)*r2*r2;
      un=(+cam.focal)*x*dist;vn=(+cam.focal)*y*dist;
    }else return null;
    var scale=Math.max(cam.width,cam.height),uv=[un*scale+(cam.width-1)/2,vn*scale+(cam.height-1)/2,q[2]];
    return finite3(uv)?uv:null;
  }
  function solve(a,b){var m=a.map(function(row,i){return row.slice().concat(b[i]);});for(var c=0;c<3;c++){
    var k=c;for(var r=c+1;r<3;r++)if(Math.abs(m[r][c])>Math.abs(m[k][c]))k=r;
    if(Math.abs(m[k][c])<1e-12)return null;var sw=m[c];m[c]=m[k];m[k]=sw;
    var d=m[c][c];for(var j=c;j<4;j++)m[c][j]/=d;
    for(var rr=0;rr<3;rr++)if(rr!==c){var factor=m[rr][c];for(j=c;j<4;j++)m[rr][j]-=factor*m[c][j];}
  }return m.map(function(row){return row[3];});}
  function median(xs){if(!xs.length)return NaN;var a=xs.slice().sort(function(a,b){return a-b;});return a.length%2?a[a.length>>1]:(a[a.length/2-1]+a[a.length/2])/2;}
  function fit(points,measures,shots,cameras,origin,crs,offset){
    var ids=Object.create(null);points.forEach(function(p){ids[p.id]=p;});var obs=[];
    Object.keys(measures).forEach(function(key){var k=key.indexOf('|');if(k<0)return;var pid=key.slice(0,k),photo=key.slice(k+1),p=ids[pid],shot=shots[photo];if(!p||!shot)return;
      var enu=groundToEnu(p,crs,origin,offset),xy=measures[key];if(!Array.isArray(xy)||xy.length!==2)return;
      obs.push({pid:pid,image:photo,enu:enu,xy:xy,shot:shot,cam:cameras[shot.camera]});
    });
    var unique=function(f){return new Set(obs.map(f)).size;};
    if(obs.length<6||unique(function(o){return o.pid;})<3||unique(function(o){return o.image;})<2)throw Error(tr('Marque 3 pontos distintos em pelo menos 2 fotos (mínimo de 6 marcas).'));
    var init=[];obs.forEach(function(o){var gp=o.shot.gps_position,rel=o.shot.relative_altitude;
      if(gp&&gp.length===3&&Number.isFinite(+rel))init.push(+gp[2]-(+rel)-o.enu[2]);});
    var t=[0,0,init.length?median(init):-80],damping=1;
    function cost(t,all){var vals=[],sum=0;for(var n=0;n<obs.length;n++){
      var o=obs[n],p=project(o.enu,o.shot,o.cam,t);if(!p)return {cost:Infinity,rs:[]};
      var dx=p[0]-o.xy[0],dy=p[1]-o.xy[1],norm=Math.hypot(dx,dy),delta=25;
      sum+=norm>delta?delta*(norm-delta/2):norm*norm/2;vals.push([dx,dy]);
    }return {cost:sum,rs:vals};}
    for(var itr=0;itr<60;itr++){
      var base=cost(t);if(!Number.isFinite(base.cost))throw Error(tr('Marcas ficam atrás das câmeras no alinhamento inicial. Confira EPSG/Z.'));
      var A=[[0,0,0],[0,0,0],[0,0,0]],b=[0,0,0];
      obs.forEach(function(o,i){var pr=project(o.enu,o.shot,o.cam,t),der=[];
        for(var k=0;k<3;k++){var inc=t.slice();inc[k]+=.01;var pn=project(o.enu,o.shot,o.cam,inc);if(!pn)throw Error(tr('Instabilidade no ajuste.'));der.push([(pn[0]-pr[0])/.01,(pn[1]-pr[1])/.01]);}
        var rs=base.rs[i],w=Math.min(1,25/Math.max(Math.hypot(rs[0],rs[1]),1e-9));
        for(k=0;k<3;k++){b[k]-=w*(der[k][0]*rs[0]+der[k][1]*rs[1]);for(var j=0;j<3;j++)A[k][j]+=w*(der[k][0]*der[j][0]+der[k][1]*der[j][1]);}
      });
      var improved=false,lastStep=[0,0,0];for(var tries=0;tries<12;tries++){
        var at=A.map(function(r){return r.slice();});for(var d=0;d<3;d++)at[d][d]+=damping;
        lastStep=solve(at,b);if(!lastStep)throw Error(tr('Geometria singular para a predição.'));var nt=t.map(function(v,i){return v+lastStep[i];});
        if(cost(nt).cost<base.cost){t=nt;damping=Math.max(1e-5,damping/3);improved=true;break;}damping*=4;
      }if(!improved||Math.max.apply(null,lastStep.map(Math.abs))<1e-6)break;
    }
    var rs=cost(t).rs,errors=rs.map(function(x){return Math.hypot(x[0],x[1]);});
    var result={translation:t,median_px:median(errors),rmse_px:Math.sqrt(errors.reduce(function(s,x){return s+x*x;},0)/errors.length),n_measures:obs.length,n_points:unique(function(o){return o.pid;}),n_images:unique(function(o){return o.image;})};
    if(result.median_px>150)throw Error(tr('Resíduos altos (')+result.median_px.toFixed(1)+tr('px). Confira EPSG e medições.'));return result;
  }
  return {crsInfo:crsInfo,crsToLla:crsToLla,groundToEnu:groundToEnu,project:project,fit:fit};
});
