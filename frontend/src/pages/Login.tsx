import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertCircle, Lock } from 'lucide-react';
import { GoogleAuthButton } from '../components/auth/GoogleAuthButton';
import { useAuth } from '../hooks/useAuth';

export default function Login() {
  const { signIn, isSigningIn, error } = useAuth();

  return (
    <div className="flex items-center justify-center flex-1 py-16">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2" aria-hidden="true">
            <Lock className="h-10 w-10 text-muted-foreground" />
          </div>
          <CardTitle>Sign in to Doc2AI</CardTitle>
          <CardDescription>
            This instance belongs to a single Google account, the one set in OWNER_EMAIL. Sign in
            with it to manage your sources.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <GoogleAuthButton onClick={() => void signIn()} loading={isSigningIn} />
        </CardContent>
      </Card>
    </div>
  );
}
