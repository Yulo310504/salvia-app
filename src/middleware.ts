import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC = ['/login', '/paciente/entrar', '/paciente/auth', '/paciente/manifest.webmanifest', '/paciente/icone', '/sw.js', '/api/cron'];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p + '/'));

  const isPatientArea = path === '/paciente' || path.startsWith('/paciente/');

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = isPatientArea ? '/paciente/entrar' : '/login';
    return NextResponse.redirect(url);
  }

  // Nutricionista e equipe: verificação em duas etapas obrigatória.
  // A área do paciente não exige (o acesso é por código enviado ao e-mail).
  if (user && !isPatientArea && !path.startsWith('/login/mfa')) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.currentLevel !== 'aal2') {
      const url = request.nextUrl.clone();
      url.pathname = '/login/mfa';
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)'],
};
