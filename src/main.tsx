import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { setBootProgress } from './utils/bootLoader';

setBootProgress(64, '正在初始化 3D 渲染環境…');

createRoot(document.getElementById('root')!).render(<App />);
