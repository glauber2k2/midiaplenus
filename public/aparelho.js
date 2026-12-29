// Qual passo a passo de instalação serve para este aparelho. Sem dependência da tela, para poder ser testado.
export function reconhecer({ userAgent, platform, maxTouchPoints }) {
  if (/iPhone|iPod/.test(userAgent)) return { guia: 'iphone', nome: 'iPhone' };
  if (/iPad/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) return { guia: 'iphone', nome: 'iPad' }; // o iPad se apresenta como Mac
  if (/Android/.test(userAgent)) return { guia: /SamsungBrowser/.test(userAgent) ? 'samsung' : 'android', nome: 'Android' };
  if (/Macintosh/.test(userAgent) && /Version\//.test(userAgent)) return { guia: 'mac', nome: 'Mac' }; // Safari
  return { guia: 'computador', nome: 'computador' };
}
