/** Converte erros do Supabase/Postgres/Auth em mensagens claras em PT-BR. */
export function errorMessage(err: unknown): string {
  if (!err) return 'Ocorreu um erro inesperado.'
  const e = err as { message?: string; code?: string }
  const msg = e.message ?? String(err)

  const map: [RegExp, string][] = [
    [/Invalid login credentials/i, 'E-mail ou senha incorretos.'],
    [/Email not confirmed/i, 'Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.'],
    [/banned/i, 'Seu acesso está bloqueado. Procure o engenheiro responsável.'],
    [/User already registered/i, 'Já existe uma conta com este e-mail.'],
    [/Signups not allowed|signup.*disabled/i, 'Cadastro público desativado. Solicite acesso ao engenheiro responsável.'],
    [/Database error saving new user/i, 'Não foi possível concluir o cadastro. Verifique se o e-mail ou o RG já estão cadastrados, se os dados estão corretos e, na configuração inicial, se o código é válido.'],
    [/rate limit|too many requests/i, 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.'],
    [/Password should be|weak password/i, 'Senha fraca. Use pelo menos 8 caracteres com maiúsculas, minúsculas, números e símbolos.'],
    [/New password should be different/i, 'A nova senha deve ser diferente da atual.'],
    [/Auth session missing|JWT expired|invalid JWT/i, 'Sua sessão expirou. Faça login novamente.'],
    [/Failed to fetch|NetworkError|Load failed/i, 'Sem conexão com o servidor. Verifique sua internet.'],
    [/row-level security|permission denied/i, 'Você não tem permissão para realizar esta operação.'],
    [/Payload too large|maximum allowed size/i, 'Arquivo muito grande. Cada imagem deve ter no máximo 5 MB.'],
    [/mime type|invalid_mime/i, 'Formato de arquivo não permitido. Use JPG, PNG ou WEBP.'],
    [/duplicate key/i, 'Registro duplicado.'],
  ]
  for (const [re, text] of map) if (re.test(msg)) return text

  // Erros de regra de negócio vindos das funções do banco já estão em PT-BR
  if (e.code === 'P0001' || e.code === '42501' || /[áéíóúãõç]/i.test(msg)) return msg
  return 'Não foi possível concluir a operação. Tente novamente.'
}
