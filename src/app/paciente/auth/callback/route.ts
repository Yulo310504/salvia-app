import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Link do e-mail (fluxo PKCE): troca o código pela sessão e segue para o app.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const url = request.nextUrl.clone();
  url.search = '';
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) { url.pathname = '/paciente'; return NextResponse.redirect(url); }
  }
  url.pathname = '/paciente/entrar';
  url.searchParams.set('erro', 'link');
  return NextResponse.redirect(url);
}
