import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';
export const alt = 'Focentia';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpenGraphImage() {
  const logoPath = path.join(process.cwd(), 'public', 'logo-navy.png');
  const logoData = await readFile(logoPath);
  const logoSrc = `data:image/png;base64,${logoData.toString('base64')}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#F3F6FB',
          gap: '28px',
        }}
      >
        <img
          src={logoSrc}
          alt="Focentia"
          width={180}
          height={224}
          style={{ objectFit: 'contain' }}
        />
        <div
          style={{
            fontSize: 56,
            fontWeight: 700,
            color: '#111827',
            letterSpacing: '-0.03em',
          }}
        >
          Focentia
        </div>
      </div>
    ),
    { ...size },
  );
}
