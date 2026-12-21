import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./tests/browser', timeout:45000, use:{baseURL:'http://127.0.0.1:5178',headless:true,
 launchOptions:process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}},
 webServer:{command:'npm run dev -- --host 127.0.0.1 --port 5178 --strictPort',url:'http://127.0.0.1:5178',
 env:{VITE_SUPABASE_URL:'http://127.0.0.1:54321',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock_test'},reuseExistingServer:false}
});
