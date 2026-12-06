const assert=require('node:assert/strict');
const G=require('../public/geometry.js');
assert.deepEqual(G.crsToLla(12,45,'EPSG:4326'),[12,45]);
const utm=G.crsToLla(500000,0,'EPSG:32631');
assert.ok(Math.abs(utm[0]-3)<1e-9&&Math.abs(utm[1])<1e-9);
assert.deepEqual(G.groundToEnu({x:12,y:45,z:100},'EPSG:4326',{longitude:12,latitude:45,altitude:100},0),[0,0,0]);
assert.deepEqual(G.project([0,0,10],{rotation:[0,0,0],translation:[0,0,0]},{projection_type:'perspective',focal:0.8,width:1000,height:800}),[499.5,399.5,10]);
assert.throws(()=>G.fit([],{}, {},{}, {},'EPSG:4326',0),/Marque 3/);
console.log('Geometry: 5 checks passed');
