import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import { queryClient, refreshMeta } from './lib/api';
import { makeRouter } from './lib/router';
import { ui } from './lib/ui';
import App from './app/App';
import './styles.css';

refreshMeta().then(({ dev }) => {
  ui.set({ review: !!dev });   // 배포본은 로그인 뒤 회계팀으로 확인되면 보임
  createRoot(document.getElementById('root')).render(<QueryClientProvider client={queryClient}><RouterProvider router={makeRouter(App)} /></QueryClientProvider>);
});
