/* Data-only plugin localization. No eval, HTML injection, or network requests. */
(function(root){
  'use strict';
  var catalogs={}, active='en', choice='auto', storageKey='webodm.gcp-prediction-sfm.language';
  function own(o,k){return o&&Object.prototype.hasOwnProperty.call(o,k);}
  function t(key){var m=catalogs[active]&&catalogs[active].messages, en=catalogs.en&&catalogs.en.messages;
    return own(m,key)?m[key]:own(en,key)?en[key]:key;}
  function selectLanguage(lang){var keys=Object.keys(catalogs), normalized=String(lang||'').toLowerCase().replace(/_/g,'-');
    return keys.find(function(k){return k.toLowerCase()===normalized;})||keys.find(function(k){return k.toLowerCase().split('-')[0]===normalized.split('-')[0];})||'en';}
  // Legacy server statuses and error messages use Portuguese message IDs.
  function server(message){if(typeof message!=='string')return '';var en=catalogs.en&&catalogs.en.messages||{};
    if(own(en,message))return t(message);
    var prefix=Object.keys(en).filter(function(k){return k.length>8&&k.endsWith(' ')&&message.startsWith(k);}).sort(function(a,b){return b.length-a.length;})[0];
    return prefix?t(prefix)+message.slice(prefix.length):message;
  }
  function init(el){var payload=document.getElementById('gpl-language-data');try{catalogs=JSON.parse(payload.textContent)||{};}catch(e){catalogs={};}
    try{choice=localStorage.getItem(storageKey)||'auto';}catch(e){choice='auto';}
    if(choice!=='auto'&&!own(catalogs,choice))choice='auto';
    active=choice==='auto'?selectLanguage(document.documentElement.lang||'en'):choice;
    var walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),node;
    while((node=walker.nextNode())){if(node.parentElement.closest('script,style,select#gpl-language'))continue;var raw=node.nodeValue,key=raw.trim();if(key&&t(key)!==key)node.nodeValue=raw.replace(key,function(){return t(key);});}
    el.querySelectorAll('[title],[placeholder]').forEach(function(e){['title','placeholder'].forEach(function(a){if(e.hasAttribute(a))e.setAttribute(a,t(e.getAttribute(a)));});});
    var select=document.getElementById('gpl-language');if(!select)return;
    select.add(new Option(t('Automático (WebODM)'),'auto'));
    Object.keys(catalogs).forEach(function(code){select.add(new Option(catalogs[code].name,code));});select.value=choice;
    select.addEventListener('change',function(){var next=select.value;if(!root.confirm(t('Alterar idioma reinicia a interface. Salve as marcações JSON antes de continuar. Deseja prosseguir?'))){select.value=choice;return;}
      try{localStorage.setItem(storageKey,next);root.location.reload();}catch(e){select.value=choice;root.alert('Language preference could not be saved.');}
    });
  }
  root.GCPI18n={init:init,t:t,server:server};
})(window);
