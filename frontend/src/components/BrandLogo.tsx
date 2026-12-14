import { useEffect, useState } from 'react';
import { useTheme } from '../lib/theme';

interface BrandLogoProps {
  systemName: string;
  subtitle?: string;
  size?: 'md' | 'lg';
}

/**
 * Usa exclusivamente os arquivos oficiais colocados em public/brand/:
 * - /brand/logo-light.svg (tema claro)
 * - /brand/logo-dark.svg  (tema escuro)
 * Nunca desenha, gera, recolore, distorce nem recorta o logo.
 * Se o arquivo estiver ausente, exibe apenas o nome do sistema.
 */
export function BrandLogo({ systemName, subtitle, size = 'md' }: BrandLogoProps) {
  const { resolvedTheme } = useTheme();
  const src = resolvedTheme === 'dark' ? '/brand/logo-dark.svg' : '/brand/logo-light.svg';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  return (
    <div className={`brand-logo ${size === 'lg' ? 'brand-logo-lg' : ''}`}>
      {!imgFailed && (
        <img
          src={src}
          alt={systemName}
          className="brand-logo-img"
          onError={() => setImgFailed(true)}
        />
      )}
      <div className="brand-logo-text">
        <span className="brand-logo-title">{systemName}</span>
        {subtitle && <span className="brand-logo-sub">{subtitle}</span>}
      </div>
    </div>
  );
}
