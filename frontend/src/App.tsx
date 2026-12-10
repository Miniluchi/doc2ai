import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, LogOut } from 'lucide-react';
import './App.css';
import Doc2aiLogoUrl from './assets/doc2ai-full.svg';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { useMonitoring } from './hooks/useMonitoring';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';

/** Mounted only once signed in: its API calls would otherwise all answer 401. */
function MonitoringIndicator() {
  const { status } = useMonitoring();
  if (!status?.isRunning) return null;

  return (
    <div className="flex items-center gap-1">
      <div className="h-2 w-2 bg-green-500 rounded-full animate-pulse" />
      <span className="text-xs">Online</span>
    </div>
  );
}

function AppShell() {
  const { status, account, signOut } = useAuth();

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b">
        <div className="container mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src={Doc2aiLogoUrl} className="h-8 w-8" alt="Doc2AI logo" />
            <h1 className="text-2xl font-bold">Doc2AI</h1>
            <Badge variant="secondary">Self-hosted</Badge>
          </div>
          {status === 'authenticated' && account && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">{account.email}</span>
              <Button variant="ghost" size="sm" onClick={() => void signOut()}>
                <LogOut className="h-4 w-4" />
                Sign out
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className="container mx-auto px-6 py-8 flex-1 flex flex-col">
        {status === 'loading' && (
          <div className="flex flex-1 items-center justify-center" aria-label="Loading">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        )}
        {status === 'unauthenticated' && <Login />}
        {status === 'authenticated' && <Dashboard />}
      </main>

      <footer className="border-t">
        <div className="container mx-auto px-6 py-4">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <p>Doc2AI - Automatic documentation converter for developers</p>
            {status === 'authenticated' && <MonitoringIndicator />}
          </div>
        </div>
      </footer>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

export default App;
