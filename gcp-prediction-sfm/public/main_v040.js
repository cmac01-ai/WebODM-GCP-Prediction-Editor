(function($){
'use strict';
if(!$)return;
$(function(){
  var $root=$('#gpl-root');if(!$root.length)return;
  var L=window.GCPI18n; L.init($root[0]); var tr=L.t;
  var G=window.GCPGeometry,admin=$root.attr('data-admin')==='true';
  var state={shots:{},cameras:{},origin:null,task:'',photos:new Map(),points:[],measures:{},image:'',point:'',alignment:[0,0,0],result:null};
  var canvas=document.getElementById('gpl-canvas'),view=document.getElementById('gpl-view'),ctx=canvas.getContext('2d');
  var photo=null,photoName='',photoObjectUrl='',scale=1,offsetX=0,offsetY=0,drag=null;
  var $banner=$('#gpl-banner');
  function banner(msg,level){$banner.removeClass('alert-danger alert-info alert-success alert-warning').addClass('alert-'+(level||'info')).text(msg);}
  function footer(msg){$('#gpl-foot').text(msg);}
  function err(xhr){return xhr.responseJSON&&xhr.responseJSON.error?L.server(xhr.responseJSON.error):tr('Falha na comunicação com o servidor WebODM.');}
  function csrf(){var m=document.cookie.match(/(?:^|; )csrftoken=([^;]*)/);return m?decodeURIComponent(m[1]):'';}
  function csvRecords(text){var lines=String(text).replace(/^\uFEFF/,'').split(/\r?\n/).filter(function(x){return x.trim();});if(!lines.length)throw Error(tr('CSV vazio.'));
    var sep=[';',',','\t'].map(function(c){return {c:c,n:lines[0].split(c).length};}).sort(function(a,b){return b.n-a.n;})[0].c;
    return lines.map(function(line){var out=[],v='',quoted=false;for(var i=0;i<line.length;i++){var ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){v+='"';i++;}else quoted=!quoted;}else if(ch===sep&&!quoted){out.push(v.trim());v='';}else v+=ch;}out.push(v.trim());return out;});
  }
  function readCsv(text){var rows=csvRecords(text),head=rows.shift().map(function(v){return v.trim().toLowerCase();});var cols=['id','x','y','z'].map(function(k){var i=head.indexOf(k);if(i<0)throw Error(tr('CSV precisa conter id,x,y,z.'));return i;});var typeCol=head.indexOf('type'),t=typeCol>=0?typeCol:head.indexOf('tipo'),seen=new Set(),points=[];
    rows.forEach(function(r){var id=(r[cols[0]]||'').trim();if(!id)return;if(/[\s|]/.test(id)||seen.has(id))throw Error(tr('ID inválido ou repetido: ')+id);seen.add(id);
      var xyz=cols.slice(1).map(function(c){var value=(r[c]||'').trim();return value?Number(value.replace(',','.')):NaN;});if(xyz.some(function(x){return !Number.isFinite(x);}))throw Error(tr('XYZ inválido para ')+id);
      var tipo=t<0?'GCP':String(r[t]||'GCP').toUpperCase().trim();points.push({id:id,x:xyz[0],y:xyz[1],z:xyz[2],tipo:['CHECK','CHECKPOINT','CHK','CHECAGEM'].indexOf(tipo)>=0?'CHECK':'GCP'});
    });if(!points.length)throw Error(tr('Nenhum ponto no CSV.'));return points;
  }
  function readFile(file){return new Promise(function(resolve,reject){var reader=new FileReader();reader.onload=function(){resolve(reader.result);};reader.onerror=function(){reject(reader.error);};reader.readAsText(file,'UTF-8');});}
  function download(filename,text,mime){var blob=new Blob([text],{type:mime||'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1200);}
  function photoMatches(name){return state.photos.get(name)||state.photos.get(name.toLowerCase())||null;}
  function camFor(name){var sh=state.shots[name];return sh&&state.cameras[sh.camera];}
  function validReconstruction(){if(!Object.keys(state.shots).length)throw Error(tr('Carregue uma orientação da tarefa ou dos arquivos salvos primeiro.'));}
  function refreshStatus(){ $.getJSON('status').done(function(d){if(admin){$('#gpl-settings').show();$('#gpl-dir').val(d.root||d.candidates&&d.candidates[0]||'');$('#gpl-save').prop('disabled',!d.editable);}banner(L.server(d.message),d.found?'success':'warning');}).fail(function(x){banner(err(x),'danger');}); }
  function refreshTasks(){var $select=$('#gpl-task').empty().append($('<option/>').val('').text(tr('Selecionar tarefa...')));$.getJSON('tasks').done(function(data){data.tasks.forEach(function(t){var r=t.files['reconstruction.json']&&t.files['reconstruction.json'].found,l=t.files['reference_lla.json']&&t.files['reference_lla.json'].found;var ok=r&&l;var label=t.name+(ok?' ['+t.source+']':tr(' (sem arquivos OpenSfM; fonte: ')+t.source+')');$select.append($('<option/>').val(t.uuid).text(label).prop('disabled',!ok));});footer(data.count+tr(' tarefa(s) do WebODM · ')+data.with_reconstruction+tr(' com reconstruction.json disponível.'));if(!data.count)banner(tr('Nenhuma tarefa autorizada encontrada no WebODM.'),'warning');else if(!data.with_reconstruction)banner(tr('As tarefas estão visíveis, mas o reconstruction.json não foi localizado. Confira se o processamento OpenSfM foi exportado para os resultados.'),'warning');}).fail(function(x){banner(err(x),'danger');});}
  function clearCurrentImage(){if(photoObjectUrl){URL.revokeObjectURL(photoObjectUrl);photoObjectUrl='';}photo=null;photoName='';}
  function applyOrientation(recs, origin, source){
    if(!Array.isArray(recs)||!recs.length)throw Error(tr('Reconstrução OpenSfM inválida: o JSON deve conter uma lista de reconstruções.'));
    var rec=recs.reduce(function(best,r){return !best||Object.keys(r.shots||{}).length>Object.keys(best.shots||{}).length?r:best;},null);
    if(!rec||!rec.shots||!rec.cameras||!Object.keys(rec.shots).length)throw Error(tr('Orientação sem câmeras ou fotografias (shots/cameras).'));
    origin=origin&&origin.latitude!==undefined?origin:rec.reference_lla;
    if(!origin||!Number.isFinite(Number(origin.latitude))||!Number.isFinite(Number(origin.longitude))||!Number.isFinite(Number(origin.altitude)))
      throw Error(tr('reference_lla.json inválido: latitude, longitude e altitude numéricas são necessárias.'));
    var cameraIds=Object.keys(rec.cameras);
    for(var name in rec.shots){if(Object.prototype.hasOwnProperty.call(rec.shots,name)&&!rec.cameras[rec.shots[name].camera])
      throw Error(tr('Câmera ausente para ')+name+tr('. Confira os arquivos de orientação.'));}
    state.shots=rec.shots;state.cameras=rec.cameras;state.origin=origin;state.task=source;state.image='';
    clearCurrentImage();state.alignment=[0,0,0];state.result=null;
    renderImages();refit();draw();
    banner(tr('Orientação carregada (')+source+'): '+Object.keys(state.shots).length+tr(' fotografias, ')+cameraIds.length+tr(' modelo(s) de câmera. Selecione a pasta de fotos.'),'success');
  }
  async function loadOrientation(){var uuid=$('#gpl-task').val();if(!uuid){banner(tr('Selecione uma tarefa ou use os arquivos salvos abaixo.'),'warning');return;}banner(tr('Lendo arquivos OpenSfM da tarefa...'),'info');
    try{var urls=['orientation?uuid='+encodeURIComponent(uuid)+'&file=reconstruction.json','orientation?uuid='+encodeURIComponent(uuid)+'&file=reference_lla.json'];
      var response=await Promise.all(urls.map(function(u){return fetch(u,{credentials:'same-origin',cache:'no-store'});}));
      for(var i=0;i<response.length;i++)if(!response[i].ok)throw Error(tr('Não foi possível ler ')+(i?'reference_lla.json':'reconstruction.json')+' (HTTP '+response[i].status+').');
      var values=await Promise.all(response.map(function(r){return r.json();}));
      applyOrientation(values[0],values[1],tr('tarefa ')+uuid);
    }catch(e){banner(e.message,'danger');}
  }
  async function loadLocalOrientation(){
    var rf=$('#gpl-reconstruction-file')[0].files[0],lf=$('#gpl-reference-file')[0].files[0];
    if(!rf||!lf){banner(tr('Selecione reconstruction.json e reference_lla.json do mesmo processamento.'),'warning');return;}
    if(rf.name.toLowerCase()!=='reconstruction.json'||lf.name.toLowerCase()!=='reference_lla.json'){
      banner(tr('Selecione os arquivos com os nomes reconstruction.json e reference_lla.json, respectivamente.'),'warning');return;}
    if(rf.size>100*1024*1024||lf.size>100*1024){banner(tr('Arquivo JSON muito grande para a leitura permitida.'),'danger');return;}
    $('#gpl-load-local').prop('disabled',true);banner(tr('Lendo orientação salva diretamente do computador...'),'info');
    try{
      var parts=await Promise.all([readFile(rf),readFile(lf)]);
      var recs=JSON.parse(parts[0]),origin=JSON.parse(parts[1]);
      applyOrientation(recs,origin,tr('arquivos locais'));
      $('#gpl-local-status').text(tr('Carregados: ')+rf.name+tr(' e ')+lf.name+tr('. Os arquivos permanecem no seu computador.'));
    }catch(e){banner(tr('Falha ao carregar orientação local: ')+e.message,'danger');}
    finally{$('#gpl-load-local').prop('disabled',false);}
  }
  function loadPhotos(files){state.photos.clear();var count=0;Array.from(files||[]).forEach(function(f){if(!/\.(jpe?g|png|webp)$/i.test(f.name))return;var key=f.name.toLowerCase();if(state.photos.has(key)){count++;return;}state.photos.set(key,f);});clearCurrentImage();if(state.image)showImage(state.image);renderImages();$('#gpl-photo-count').text(state.photos.size+tr(' imagem(ns)')+(count?tr(' · nomes duplicados: ')+count:''));banner(tr('Imagens selecionadas no navegador. Nenhuma fotografia foi enviada ao servidor.'),'success');}
  function renderPoints(){var $b=$('#gpl-points').empty();$('#gpl-points-count').text('('+state.points.length+')');
    state.points.forEach(function(p){var $tr=$('<tr/>').toggleClass('gpl-selected',p.id===state.point),$ch=$('<input/>',{type:'checkbox'}).prop('checked',p.tipo==='CHECK');
      $ch.on('change',function(){p.tipo=this.checked?'CHECK':'GCP';refit();renderPoints();draw();});
      var n=Object.keys(state.measures).filter(function(key){return key.indexOf(p.id+'|')===0;}).length;
      $tr.append($('<td/>').text(p.id),$('<td/>').append($ch),$('<td/>').text(p.x.toFixed(3)),$('<td/>').text(p.y.toFixed(3)),$('<td/>').text(p.z.toFixed(3)),$('<td/>').text(n));
      $tr.on('click',function(ev){if(ev.target.type==='checkbox')return;state.point=p.id;renderPoints();draw();});$b.append($tr);
    });$('#gpl-current').text((state.image||tr('Sem imagem'))+' · '+(state.point||tr('Selecione um ponto')));
  }
  function renderImages(){var $el=$('#gpl-images').empty(),names=Object.keys(state.shots).sort(),filter=$('#gpl-filter').val().trim().toLowerCase();var showing=0;
    names.forEach(function(n){if(filter&&!n.toLowerCase().includes(filter))return;showing++;var $b=$('<button/>',{type:'button',class:'gpl-imageitem'}).toggleClass('active',n===state.image);
      var cnt=Object.keys(state.measures).filter(function(k){return k.endsWith('|'+n);}).length;
      $b.text(n+(cnt?' · '+cnt:'')+(photoMatches(n)?' ✓':'')).on('click',function(){showImage(n);});$el.append($b);
    });$('#gpl-images-count').text('('+showing+'/'+names.length+')');}
  async function showImage(name){state.image=name;renderImages();renderPoints();clearCurrentImage();draw();var file=photoMatches(name);if(!file){footer(tr('Foto ')+name+tr(' não encontrada na pasta selecionada. Confira nomes e extensões.'));return;}
    var url=URL.createObjectURL(file);photoObjectUrl=url;photoName=name;
    try{var img=new Image();await new Promise(function(resolve,reject){img.onload=resolve;img.onerror=function(){reject(Error(tr('Não foi possível abrir a imagem.')));};img.src=url;});
      if(state.image!==name||photoObjectUrl!==url){URL.revokeObjectURL(url);return;}
      var cam=camFor(name);if(cam&&Math.abs(img.width/img.height-cam.width/cam.height)>.002)throw Error(tr('Foto com proporção diferente da orientação; use JPEG original.'));
      photo=img;fitView();draw();footer(tr('Foto ')+name+': '+img.width+' × '+img.height+tr(' pixels. Marque um ponto por clique.'));
    }catch(e){photo=null;footer(e.message);draw();}
  }
  function resize(){var rect=view.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1),w=Math.max(10,Math.round(rect.width*dpr)),h=Math.max(10,Math.round(rect.height*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}canvas.style.width=rect.width+'px';canvas.style.height=rect.height+'px';ctx.setTransform(dpr,0,0,dpr,0,0);draw();}
  function size(){return {w:view.clientWidth,h:view.clientHeight};}
  function fitView(){if(!photo)return;var s=size(),margin=22;scale=Math.min((s.w-margin)/photo.width,(s.h-margin)/photo.height);offsetX=(s.w-photo.width*scale)/2;offsetY=(s.h-photo.height*scale)/2;draw();}
  function originalToView(u,v){if(!photo)return [0,0];var cam=camFor(state.image);return [offsetX+(u/cam.width)*photo.width*scale,offsetY+(v/cam.height)*photo.height*scale];}
  function viewToOriginal(x,y){var cam=camFor(state.image);return [(x-offsetX)/scale/photo.width*cam.width,(y-offsetY)/scale/photo.height*cam.height];}
  function predicted(p,name){if(!state.origin||!state.shots[name])return null;var cam=camFor(name);
    var enu=G.groundToEnu(p,$('#gpl-crs').val(),state.origin,Number($('#gpl-vertical').val()||0)),uv=G.project(enu,state.shots[name],cam,state.alignment);
    return uv&&uv[0]>=0&&uv[0]<cam.width&&uv[1]>=0&&uv[1]<cam.height?uv:null;
  }
  function cross(x,y,color,label,selected,dashed){var ctxs=ctx;ctxs.save();ctxs.lineWidth=selected?2.5:1.8;ctxs.strokeStyle=color;ctxs.setLineDash(dashed?[4,3]:[]);
    ctxs.beginPath();ctxs.moveTo(x-10,y);ctxs.lineTo(x-3,y);ctxs.moveTo(x+3,y);ctxs.lineTo(x+10,y);ctxs.moveTo(x,y-10);ctxs.lineTo(x,y-3);ctxs.moveTo(x,y+3);ctxs.lineTo(x,y+10);ctxs.stroke();ctxs.setLineDash([]);
    ctxs.font=(selected?'bold ':'')+'12px sans-serif';ctxs.lineWidth=3;ctxs.strokeStyle='rgba(255,255,255,.85)';ctxs.strokeText(label,x+12,y-8);ctxs.fillStyle=color;ctxs.fillText(label,x+12,y-8);ctxs.restore();}
  function draw(){if(!canvas||!ctx)return;var s=size();ctx.clearRect(0,0,s.w,s.h);if(!photo){$('#gpl-empty').show();return;}$('#gpl-empty').hide();ctx.imageSmoothingEnabled=true;ctx.drawImage(photo,offsetX,offsetY,photo.width*scale,photo.height*scale);
    state.points.forEach(function(p){var key=p.id+'|'+state.image,obs=state.measures[key],uv=obs;
      if(!uv&&$('#gpl-show-pred').prop('checked')){try{uv=predicted(p,state.image);}catch(e){return;}}
      if(!uv)return;var xy=originalToView(uv[0],uv[1]);cross(xy[0],xy[1],obs?'#ff3c3c':(p.tipo==='CHECK'?'#18b76e':'#28a5ff'),p.id,p.id===state.point,!obs);
    });}
  function centerPoint(){if(!photo||!state.point){footer(tr('Selecione imagem e ponto.'));return;}var p=state.points.find(function(p){return p.id===state.point;});if(!p)return;var uv=state.measures[p.id+'|'+state.image];
    if(!uv){try{uv=predicted(p,state.image);}catch(e){footer(e.message);return;}}if(!uv){footer(tr('Sem previsão disponível nesta fotografia. Marque outros pontos para obter o ajuste progressivo.'));return;}
    var target=originalToView(uv[0],uv[1]);if(scale*photo.width/size().w<1.1){var fac=1.8;offsetX=target[0]-(target[0]-offsetX)*fac;offsetY=target[1]-(target[1]-offsetY)*fac;scale*=fac;target=originalToView(uv[0],uv[1]);}
    offsetX+=size().w/2-target[0];offsetY+=size().h/2-target[1];draw();footer((state.measures[p.id+'|'+state.image]?tr('Marcação'):tr('Predição'))+tr(' centralizada: ')+p.id);}
  function updateMarks(x,y){if(!photo||!state.point){footer(tr('Selecione um ponto da tabela.'));return;}var uv=viewToOriginal(x,y),cam=camFor(state.image);
    if(!(uv[0]>=0&&uv[0]<cam.width&&uv[1]>=0&&uv[1]<cam.height)){footer(tr('Clique dentro dos limites da fotografia.'));return;}
    state.measures[state.point+'|'+state.image]=uv.map(function(v){return Math.round(v*10000)/10000;});refit();renderPoints();renderImages();draw();footer(tr('Confirmado ')+state.point+tr(' em ')+state.image+': x='+uv[0].toFixed(2)+', y='+uv[1].toFixed(2)+tr(' (pixels originais).'));}
  function refit(){state.alignment=[0,0,0];state.result=null;try{if(state.points.length&&Object.keys(state.measures).length&&state.origin){state.result=G.fit(state.points,state.measures,state.shots,state.cameras,state.origin,$('#gpl-crs').val(),Number($('#gpl-vertical').val()||0));state.alignment=state.result.translation;}}
    catch(e){$('#gpl-align-info').text(tr('Ajuste: ')+e.message);draw();return;}
    if(state.result){var r=state.result,t=r.translation;$('#gpl-align-info').text('ΔE '+t[0].toFixed(2)+' m · ΔN '+t[1].toFixed(2)+' m · ΔZ '+t[2].toFixed(2)+tr(' m · mediana ')+r.median_px.toFixed(1)+' px · '+r.n_measures+tr(' marcas (inclui CHECK)'));}
    else $('#gpl-align-info').text(tr('Ajuste: marque ≥ 3 pontos em ≥ 2 fotos (≥ 6 marcas).'));draw();}
  function exportGcp(){try{validReconstruction();if(!state.points.length)throw Error(tr('Importe pontos primeiro.'));var crs=$('#gpl-crs').val().trim();try{G.crsInfo(crs);}catch(e){throw Error(tr('Código EPSG inválido ou não suportado: ')+e.message);}
    var byid=Object.create(null);state.points.forEach(function(p){byid[p.id]=p;});var lines=[crs],n=0,checks=0;
    Object.keys(state.measures).sort().forEach(function(key){var split=key.indexOf('|'),id=key.slice(0,split),name=key.slice(split+1),p=byid[id],cam=camFor(name),xy=state.measures[key];if(!p||!cam)throw Error(tr('Marca sem foto/ponto correspondente: ')+key);
      if(xy.some(function(x){return !Number.isFinite(+x);})||xy[0]<0||xy[1]<0||xy[0]>=cam.width||xy[1]>=cam.height)throw Error(tr('Pixel fora da imagem: ')+key);
      if(p.tipo==='CHECK')checks++;else n++;var label=p.tipo==='CHECK'?'CHK-'+id.replace(/^CHK-/,''):id;if(p.tipo!=='CHECK'&&/^CHK-/.test(id))throw Error(tr('ID ')+id+tr(' começa com CHK- mas é GCP.'));
      var filename=encodeURIComponent(name).replace(/%2E/gi,'.').replace(/%2D/gi,'-').replace(/%5F/gi,'_').replace(/%28/gi,'(').replace(/%29/gi,')');
      lines.push([p.x.toFixed(8),p.y.toFixed(8),p.z.toFixed(5),xy[0].toFixed(3),xy[1].toFixed(3),filename,label].join(' '));
    });if(!n)throw Error(tr('É necessário pelo menos um GCP confirmado.'));download('gcp_list.txt',lines.join('\n')+'\n');banner(tr('Exportado: ')+n+tr(' marcas GCP e ')+checks+tr(' marcas CHECK. Dados topográficos inalterados.'),'success');
  }catch(e){banner(e.message,'danger');}}
  function saveProject(){var data={version:1,reconstruction_name:'reconstruction.json',crs:$('#gpl-crs').val().trim(),vertical_offset:Number($('#gpl-vertical').val()||0),points:state.points,measures:state.measures};download('marcacoes_webodm.json',JSON.stringify(data,null,2)+'\n','application/json');footer(tr('Marcações salvas. Guarde este arquivo para continuar em outra sessão.'));}
  async function loadProject(file){try{var d=JSON.parse(await readFile(file));if(!Array.isArray(d.points)||!d.measures||typeof d.measures!=='object')throw Error(tr('Arquivo de marcações inválido.'));
    state.points=d.points.map(function(p){return {id:String(p.id),x:+p.x,y:+p.y,z:+p.z,tipo:['CHECK','CHK','CHECKPOINT'].includes(String(p.tipo).toUpperCase())?'CHECK':'GCP'};});state.measures=d.measures;
    $('#gpl-crs').val(d.crs||'EPSG:31983');$('#gpl-vertical').val(Number(d.vertical_offset)||0);state.point=state.points.length?state.points[0].id:'';
    refit();renderPoints();renderImages();draw();banner(tr('Projeto recuperado: ')+state.points.length+tr(' pontos e ')+Object.keys(state.measures).length+tr(' marcações.'),'success');
  }catch(e){banner(e.message,'danger');}}
  // Independent server-side NodeODX fast-processing flow (administrator only).
  var fastJobId='',fastPolling=null;
  function fastConfig(){return {node_id:$('#gpl-fast-node').val(),photos_dir:$('#gpl-fast-photos').val().trim()};}
  // Explicit absolute URL avoids ambiguities when a WebODM page is opened without a trailing slash.
  function fastEndpoint(name){
    var path=window.location.pathname.split('?')[0];
    var marker='/plugins/gcp-prediction-sfm';
    var at=path.indexOf(marker);
    return at>=0 ? path.substring(0,at)+marker+'/'+name : path.replace(/\/+$/,'')+'/'+name;
  }
  function fastLoadNodes(){
    var $sel=$('#gpl-fast-node'),prior=$sel.val();
    $sel.empty().append($('<option/>').val('').text(tr('Consultando nós...')));
    fastMessage(tr('Consultando cadastro de nós do WebODM…'));
    var request=$.ajax({url:fastEndpoint('fast-nodes'),method:'GET',dataType:'json',timeout:20000,cache:false});
    request.done(function(d){
      if(!d||!Array.isArray(d.nodes)){
        $sel.empty().append($('<option/>').val('').text(tr('Resposta inesperada')));
        fastMessage(tr('Resposta inesperada da API: o campo nodes não é uma lista.'));return;
      }
      $sel.empty().append($('<option/>').val('').text(tr('Selecione o nó...')));
      d.nodes.forEach(function(n){
        var label=(n.label||n.hostname)+ ' ('+n.hostname+':'+n.port+')'+(n.engine?' · '+n.engine:'');
        $sel.append($('<option/>').val(String(n.id)).text(label));
      });
      var preferred=d.nodes.find(function(n){return String(n.id)===String(prior);}) ||
        d.nodes.find(function(n){return n.label==='node-odx-1';}) ||
        d.nodes.find(function(n){return n.engine==='odx';}) || d.nodes[0];
      if(preferred){$sel.val(String(preferred.id));fastMessage(tr('Nó carregado do cadastro WebODM: ')+(preferred.label||preferred.hostname)+' · '+preferred.hostname+':'+preferred.port+tr('. Token permanece no servidor.'));}
      else fastMessage(tr('Nenhum nó cadastrado. Configure o NodeODX em Administração → Nós de processamento.'));
    }).fail(function(x,kind,detail){
      $sel.empty().append($('<option/>').val('').text(tr('Falha ao buscar nós')));
      var e=x.responseJSON&&x.responseJSON.error ? L.server(x.responseJSON.error) :
        ('HTTP '+(x.status||tr('sem resposta'))+(kind?' / '+kind:'')+(detail?' / '+String(detail).slice(0,120):''));
      fastMessage(tr('Não foi possível listar nós: ')+e+'. URL: '+fastEndpoint('fast-nodes'));
      banner(tr('Falha na consulta de nós. Confira o diagnóstico na seção Processamento rápido.'),'warning');
    });
  }
  function fastMessage(txt){$('#gpl-fast-message').text(txt);}
  function fastProgress(value){var n=Math.max(0,Math.min(100,Number(value)||0));$('#gpl-fast-bar').css('width',n+'%').text(n.toFixed(0)+'%');}
  function fastRequest(url,config){return $.ajax({url:url,type:'POST',contentType:'application/json',headers:{'X-CSRFToken':csrf()},data:JSON.stringify(config)});}
  function fastStopPolling(){if(fastPolling){clearInterval(fastPolling);fastPolling=null;}}
  function fastPoll(){if(!fastJobId)return;$.getJSON(fastEndpoint('fast-status'),{job_id:fastJobId}).done(function(d){
    fastProgress(d.progress);fastMessage(L.server(d.phase||d.state||'')+(d.images?' · '+d.images+tr(' fotos'):''));
    if(d.node_task_uuid)$('#gpl-fast-uuid').text('NodeODX: '+d.node_task_uuid);
    if(d.state==='completed'){fastStopPolling();$('#gpl-fast-start').prop('disabled',false);$('#gpl-fast-load').prop('disabled',false);$('#gpl-fast-discard').prop('disabled',!!d.node_removed);
      if(d.node_removed)fastMessage(tr('Processamento temporário já descartado. Orientações preservadas no servidor.'));
      banner(tr('OpenSfM finalizado pelo PyODX. Clique em Carregar orientação gerada.'),'success');}
    if(d.state==='failed'){$('#gpl-fast-discard').prop('disabled',true);fastStopPolling();$('#gpl-fast-start').prop('disabled',false);banner(tr('Falha PyODX: ')+L.server(d.error||d.phase),'danger');}
  }).fail(function(x){fastMessage(tr('Falha ao consultar progresso: ')+err(x));});}
  // All credentials remain on the WebODM server.
  if(admin&&$('#gpl-fast-node').length){fastLoadNodes();$('#gpl-fast-nodes-refresh').on('click',fastLoadNodes);}
  // Recover the most recent task after a browser refresh, without retaining credentials.
  if(admin&&$('#gpl-fast-panel').length){$.getJSON(fastEndpoint('fast-latest')).done(function(d){
    if(!d.job_id)return;fastJobId=d.job_id;
    fastMessage(tr('Recuperando última tarefa: ')+fastJobId);
    fastPoll();
    if(['queued','uploading','processing','downloading'].indexOf(d.state)>=0){
      $('#gpl-fast-start').prop('disabled',true);fastPolling=setInterval(fastPoll,5000);
    }
  });}
  $('#gpl-fast-check').on('click',function(){var cfg=fastConfig();if(!cfg.node_id){banner(tr('Selecione um nó cadastrado no WebODM.'),'warning');return;}
    $('#gpl-fast-check').prop('disabled',true);fastMessage(tr('Consultando NodeODX...'));
    fastRequest(fastEndpoint('fast-check'),cfg).done(function(d){fastMessage(tr('Conectado: NodeODX API ')+d.version+' · '+d.engine+' '+d.engine_version);})
     .fail(function(x){fastMessage(err(x));}).always(function(){$('#gpl-fast-check').prop('disabled',false);});
  });
  $('#gpl-fast-start').on('click',function(){var cfg=fastConfig();if(!cfg.node_id||!cfg.photos_dir){banner(tr('Selecione o nó e informe a pasta de fotos acessível pelo servidor.'),'warning');return;}
    if(!window.confirm(tr('Criar uma nova tarefa OpenSfM no NodeODX usando as fotos de ')+cfg.photos_dir+'?'))return;
    fastJobId='';fastStopPolling();fastProgress(0);$('#gpl-fast-discard').prop('disabled',true);$('#gpl-fast-load').prop('disabled',true);$('#gpl-fast-start').prop('disabled',true);
    fastMessage(tr('Criando tarefa rápida...'));fastRequest(fastEndpoint('fast-start'),cfg).done(function(d){
      fastJobId=d.job_id;fastMessage(tr('Tarefa criada: ')+d.images+tr(' fotografias.'));
      fastPoll();fastPolling=setInterval(fastPoll,5000);
    }).fail(function(x){banner(err(x),'danger');fastMessage(err(x));$('#gpl-fast-start').prop('disabled',false);});
  });
  $('#gpl-fast-discard').on('click',function(){
    if(!fastJobId)return;
    if(!window.confirm(tr('Remover a tarefa temporária OpenSfM do NodeODX?\n\nEsta ação é irreversível e será executada somente após o servidor validar reconstruction.json e reference_lla.json já salvos. As orientações continuarão disponíveis no plugin.')))return;
    var $btn=$('#gpl-fast-discard');$btn.prop('disabled',true);
    fastMessage(tr('Validando orientações e solicitando remoção segura ao NodeODX...'));
    fastRequest(fastEndpoint('fast-discard'),{job_id:fastJobId}).done(function(d){
      fastMessage(L.server(d.message)||tr('Processamento temporário descartado.'));
      banner(tr('Arquivos temporários da tarefa rápida descartados. JSONs preservados.'),'success');
      $btn.prop('disabled',true);
    }).fail(function(x){fastMessage(err(x));banner(tr('Não foi possível descartar a tarefa: ')+err(x),'warning');$btn.prop('disabled',false);});
  });
  $('#gpl-fast-load').on('click',async function(){if(!fastJobId)return;$('#gpl-fast-load').prop('disabled',true);
    try{var names=['reconstruction.json','reference_lla.json'];var vals=await Promise.all(names.map(async function(n){
      var r=await fetch(fastEndpoint('fast-orientation')+'?job_id='+encodeURIComponent(fastJobId)+'&file='+encodeURIComponent(n),{credentials:'same-origin',cache:'no-store'});
      if(!r.ok)throw Error(tr('Não foi possível carregar ')+n+' (HTTP '+r.status+')');return r.json();}));
      applyOrientation(vals[0],vals[1],'PyODX '+fastJobId);
    }catch(e){banner(e.message,'danger');}finally{$('#gpl-fast-load').prop('disabled',false);}
  });
  $('#gpl-refresh').on('click',function(){refreshTasks();refreshStatus();});
  $('#gpl-load').on('click',loadOrientation);
  $('#gpl-load-local').on('click',loadLocalOrientation);
  $('#gpl-save').on('click',function(){$.ajax({url:'set-root',type:'POST',contentType:'application/json',headers:{'X-CSRFToken':csrf()},data:JSON.stringify({root:$('#gpl-dir').val()})}).done(function(){refreshStatus();refreshTasks();}).fail(function(x){banner(err(x),'danger');});});
  $('#gpl-photos').on('change',function(){loadPhotos(this.files);});
  $('#gpl-csv').on('change',async function(){if(!this.files.length)return;try{state.points=readCsv(await readFile(this.files[0]));state.point=state.points[0].id;refit();renderPoints();draw();banner(tr('CSV importado: ')+state.points.length+tr(' pontos.'),'success');}catch(e){banner(e.message,'danger');}});
  $('#gpl-project').on('change',function(){if(this.files.length)loadProject(this.files[0]);});
  $('#gpl-save-project').on('click',saveProject);$('#gpl-export').on('click',exportGcp);$('#gpl-refit').on('click',function(){refit();});
  $('#gpl-vertical,#gpl-crs').on('change',refit);$('#gpl-show-pred').on('change',draw);
  $('#gpl-filter').on('input',renderImages);$('#gpl-focus').on('click',centerPoint);$('#gpl-fit').on('click',fitView);
  $('#gpl-undo').on('click',function(){if(!state.image||!state.point)return;delete state.measures[state.point+'|'+state.image];refit();renderPoints();renderImages();draw();footer(tr('Marcação removida.'));});
  $('#gpl-next').on('click',function(){var names=Object.keys(state.shots).sort(),i=names.indexOf(state.image);if(names.length)showImage(names[(i+1)%names.length]);});
  canvas.addEventListener('pointerdown',function(e){if(!photo)return;canvas.setPointerCapture(e.pointerId);drag={x:e.offsetX,y:e.offsetY,ox:offsetX,oy:offsetY,moved:false,button:e.button};});
  canvas.addEventListener('pointermove',function(e){if(!drag)return;var dx=e.offsetX-drag.x,dy=e.offsetY-drag.y;if(Math.hypot(dx,dy)>5)drag.moved=true;if(drag.moved){offsetX=drag.ox+dx;offsetY=drag.oy+dy;draw();}});
  canvas.addEventListener('pointerup',function(e){if(!drag)return;var was=drag;drag=null;if(!was.moved&&was.button===0)updateMarks(e.offsetX,e.offsetY);});
  canvas.addEventListener('pointercancel',function(){drag=null;});
  canvas.addEventListener('wheel',function(e){if(!photo)return;e.preventDefault();var factor=e.deltaY<0?1.15:1/1.15,next=Math.max(.02,Math.min(25,scale*factor));factor=next/scale;offsetX=e.offsetX-(e.offsetX-offsetX)*factor;offsetY=e.offsetY-(e.offsetY-offsetY)*factor;scale=next;draw();},{passive:false});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(resize).observe(view);else $(window).on('resize',resize);
  refreshStatus();refreshTasks();renderPoints();resize();
});
})(window.jQuery);
