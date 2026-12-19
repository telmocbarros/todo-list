import { fillIn, MESSAGES, type TErrorCode, type TErrorParams } from './errors.js';
import { LANGUAGES, type TLanguage } from './settings/settings.model.js';

/**
 * Error messages in every language but English, which `MESSAGES` in `errors.ts` already has. Typed so
 * that a new error code does not compile until it is translated here.
 */
const TRANSLATIONS: Record<Exclude<TLanguage, 'en'>, Record<TErrorCode, string>> = {
  'pt-PT': {
    'auth.required': 'Autenticação necessária',
    'auth.invalid_credentials': 'Email ou palavra-passe inválidos',
    'auth.email_not_verified': 'Email não verificado: siga a ligação que lhe enviámos, ou peça uma nova',
    'auth.link_invalid': 'Esta ligação é inválida ou expirou',
    'user.not_found': 'Utilizador não encontrado',
    'todo.not_found': 'Tarefa não encontrada',
    'todo.invalid_cursor': 'Cursor inválido',
    'todo.completed_in_history': 'Reabra a tarefa antes de a remover do histórico',
    'label.not_found': 'Etiqueta não encontrada',
    'label.unknown': 'A etiqueta {id} não existe',
    'label.name_taken': 'A etiqueta "{name}" já existe',
    'settings.unknown_time_zone': 'Fuso horário desconhecido: {timeZone}',
    'request.cross_site': 'Pedido de outro site bloqueado',
    'request.rate_limited': 'Demasiados pedidos, tente novamente mais tarde',
    'request.route_not_found': 'Rota não encontrada',
    'server.unavailable': 'Serviço indisponível',
    'server.error': 'Erro interno do servidor',
  },
};

/** The language to answer in, from an `Accept-Language` header: English unless we have a better match. */
export const resolveLanguage = (header: string | undefined): TLanguage => {
  const wanted = (header ?? '')
    .split(',')
    .map((part, position) => {
      const [tag = '', ...parameters] = part.trim().split(';');
      const quality = parameters.map((parameter) => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(parameter)?.[1]).find(Boolean);
      return { tag: tag.trim().toLowerCase(), quality: quality === undefined ? 1 : Number(quality), position };
    })
    .filter(({ tag, quality }) => tag !== '' && quality > 0)
    .sort((a, b) => b.quality - a.quality || a.position - b.position);

  for (const { tag } of wanted) {
    const [primary] = tag.split('-');
    const exact = LANGUAGES.find((language) => language.toLowerCase() === tag);
    // `pt-BR` is better served by `pt-PT` than by English
    const related = LANGUAGES.find((language) => language.toLowerCase().split('-')[0] === primary);
    const found = exact ?? related;
    if (found) return found;
  }
  return 'en';
};

/** The message for an error code in a language, with its parameters filled in. */
export const translate = (code: TErrorCode, params: TErrorParams | undefined, language: TLanguage): string =>
  fillIn(language === 'en' ? MESSAGES[code] : TRANSLATIONS[language][code], params);
