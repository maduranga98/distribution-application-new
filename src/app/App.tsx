import { RouterProvider } from 'react-router-dom';
import { ToastProvider } from '../ui/Toast';
import { SessionProvider } from './SessionProvider';
import { router } from './routes';

export function App() {
  return (
    <ToastProvider>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </ToastProvider>
  );
}
