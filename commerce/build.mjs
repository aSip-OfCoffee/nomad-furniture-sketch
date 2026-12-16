import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
// Publish only the storefront and its images. Server code, order records and workshop packs are not web assets.
mkdirSync('dist',{recursive:true});
const source=readFileSync('index.html','utf8');
writeFileSync('dist/index.html',source.replace('const SHOP_API_BASE = "";','const SHOP_API_BASE = "/.netlify/functions";'));
cpSync('assets','dist/assets',{recursive:true});
console.log('Storefront prepared for Netlify. Secrets remain in server environment variables.');
