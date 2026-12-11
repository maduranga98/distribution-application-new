import { RouterProvider } from 'react-router-dom';
import { ToastProvider } from '../ui/Toast';
import { AuthProvider } from './AuthProvider';
import { SessionProvider } from './SessionProvider';
import { router } from './routes';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
