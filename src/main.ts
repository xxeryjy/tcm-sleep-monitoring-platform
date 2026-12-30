import { createApp } from 'vue';
import App from './App.vue';
import 路由 from './router';
import './styles.css';
import './admin-ui.css';

createApp(App).use(路由).mount('#app');
