const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({
 testDir:'./tests/browser',workers:1,timeout:30000,
 reporter:'list',
 use:{baseURL:'http://127.0.0.1:3111',headless:true,launchOptions:process.platform==='win32'?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{},screenshot:'only-on-failure'},
 webServer:{command:'node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3111',url:'http://127.0.0.1:3111',reuseExistingServer:false,timeout:60000,env:{NEXT_PUBLIC_SUPABASE_URL:'https://test.supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fake-public-key',NEXT_TELEMETRY_DISABLED:'1'}}
});
