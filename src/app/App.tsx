import { RouterProvider } from 'react-router-dom';
import { ToastProvider } from '../ui/Toast';
import { ErrorBoundary } from './ErrorBoundary';
import { AuthProvider } from './AuthProvider';
import { SessionProvider } from './SessionProvider';
import { router } from './routes';

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <SessionProvider>
            <RouterProvider router={router} />
          </SessionProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
