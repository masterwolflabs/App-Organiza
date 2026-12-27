'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Monitor, Smartphone } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { formatBytes, FileKind, KIND_LABEL, kindOfFile, listUserFiles, originOf, StoredFile } from '@/utils/userStorage';

/** Secciones del Centro de usuario iguales a las de Master Finanzas (menús parejos en todas las apps). */

const FINANCE_URL = 'https://master-wolf-finance.vercel.app';

const Title: React.FC<{ title: string; text: string }> = ({ title, text }) => (
  <div>
    <h1 className="text-2xl font-bold">{title}</h1>
    <p className="mt-1 text-sm text-zinc-400">{text}</p>
  </div>
);

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
    <h3 className="font-semibold">{title}</h3>
    <div className="mt-3">{children}</div>
  </section>
);

const Line: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="flex items-center justify-between gap-4 border-b border-white/5 py-2 text-sm last:border-0">
    <span className="text-zinc-400">{label}</span>
    <span className="min-w-0 truncate text-right">{value}</span>
  </div>
);

const when = (iso: string | undefined, time = false) =>
  iso ? new Date(iso).toLocaleString('es-CL', time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'long' }) : '—';

/** Fechas de la cuenta; `null` mientras se leen o si no hay internet. */
function useAccountDates() {
  const [dates, setDates] = useState<{ created?: string; lastSignIn?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (alive && data.user) setDates({ created: data.user.created_at, lastSignIn: data.user.last_sign_in_at });
    });
    return () => {
      alive = false;
    };
  }, []);
  return dates;
}

export const Informacion: React.FC<{ email: string; providers: string[]; onGoProfile: () => void }> = ({ email, providers, onGoProfile }) => {
  const dates = useAccountDates();
  return (
    <>
      <Title title="Información de cuenta" text="Tu cuenta es una sola para todas las apps de Master Wolf." />
      <Card title="Datos de la cuenta">
        <Line label="Correo principal" value={email} />
        <Line label="Cuenta creada" value={when(dates?.created)} />
        <button type="button" onClick={onGoProfile} className="mt-3 text-sm font-semibold text-sky-400 hover:text-sky-300">
          Editar mi perfil
        </button>
      </Card>
      <Card title="Métodos de acceso">
        <Line label="Google" value={providers.includes('google') ? 'Vinculado' : 'No vinculado'} />
        <Line label="Correo y contraseña" value={providers.includes('email') ? 'Activo' : 'No configurado'} />
      </Card>
    </>
  );
};

const Soon = () => <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-zinc-400">Próximamente</span>;

export const Vinculaciones: React.FC<{ providers: string[] }> = ({ providers }) => (
  <>
    <Title title="Cuentas y servicios vinculados" text="Con qué entras y qué está conectado a tu cuenta." />
    <Card title="Conectadas">
      <Line label="Google (inicio de sesión)" value={providers.includes('google') ? 'Conectado' : 'No conectado'} />
      <Line label="Apps de Master Wolf" value="Con esta misma cuenta" />
    </Card>
    <Card title="Más adelante">
      <Line label="Google Calendar" value={<Soon />} />
      <Line label="Otros servicios" value={<Soon />} />
    </Card>
  </>
);

export const Facturacion: React.FC<{ onGoPlan: () => void }> = ({ onGoPlan }) => (
  <>
    <Title title="Facturación" text="Los cobros todavía no están activos: no se te está cobrando nada." />
    <Card title="Tu plan">
      <button type="button" onClick={onGoPlan} className="text-sm font-semibold text-sky-400 hover:text-sky-300">Ver mi plan</button>
    </Card>
    <Card title="Pagos">
      <Line label="Historial de transacciones" value={<Soon />} />
      <Line label="Datos para tus boletas" value={<Soon />} />
      <Line label="Métodos de pago" value={<Soon />} />
    </Card>
  </>
);

export const EsteDispositivo: React.FC = () => {
  const dates = useAccountDates();
  const device = useMemo(() => {
    const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
    const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    return { name: [browser, os].filter(Boolean).join(' · '), mobile: /Mobi|iPhone|Android/.test(ua) };
  }, []);
  const Icon = device.mobile ? Smartphone : Monitor;
  return (
    <Card title="Este dispositivo">
      <div className="flex items-center gap-3 text-sm">
        <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
        <div className="min-w-0">
          <p>{device.name}</p>
          <p className="text-xs text-zinc-500">Último inicio: {when(dates?.lastSignIn, true)}</p>
        </div>
      </div>
    </Card>
  );
};

export const Almacenamiento: React.FC<{ userId: string }> = ({ userId }) => {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    listUserFiles(userId)
      .then((f) => alive && setFiles(f))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [userId]);

  const total = (files ?? []).reduce((s, f) => s + f.size, 0);
  const group = (key: (f: StoredFile) => string) => {
    const out = new Map<string, { count: number; size: number }>();
    (files ?? []).forEach((f) => {
      const cur = out.get(key(f)) ?? { count: 0, size: 0 };
      out.set(key(f), { count: cur.count + 1, size: cur.size + f.size });
    });
    return [...out.entries()].sort((a, b) => b[1].size - a[1].size);
  };

  return (
    <>
      <Title title="Almacenamiento" text="Los archivos que subiste desde cualquiera de tus apps." />
      {failed ? (
        <p className="text-sm text-rose-300">No se pudo leer el almacenamiento. Revisa tu internet y vuelve a entrar.</p>
      ) : !files ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
        </div>
      ) : (
        <>
          <Card title="Espacio utilizado">
            <p className="text-2xl font-bold">{formatBytes(total)}</p>
            <p className="text-xs text-zinc-500">
              {files.length} {files.length === 1 ? 'archivo' : 'archivos'}
            </p>
          </Card>
          {files.length === 0 ? (
            <p className="text-sm text-zinc-500">Todavía no has subido archivos.</p>
          ) : (
            <>
              <Card title="Por tipo">
                {group((f) => KIND_LABEL[kindOfFile(f) as FileKind]).map(([label, v]) => (
                  <Line key={label} label={`${label} (${v.count})`} value={formatBytes(v.size)} />
                ))}
              </Card>
              <Card title="Por origen">
                {group(originOf).map(([label, v]) => (
                  <Line key={label} label={`${label} (${v.count})`} value={formatBytes(v.size)} />
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
};

export const Datos: React.FC = () => (
  <>
    <Title title="Datos y privacidad" text="Qué pasa con lo que guardas." />
    <Card title="Tus datos">
      <p className="text-sm text-zinc-300">Tu espacio personal es privado y está asociado a tu cuenta. Lo que guardas dentro de una empresa lo ven sus miembros.</p>
      <p className="mt-3 text-sm text-zinc-500">Pedir una copia de tus datos: próximamente.</p>
    </Card>
    <Card title="Borrar mis datos">
      <p className="text-sm text-zinc-300">Se hace desde Master Finanzas, en Datos y privacidad, con doble confirmación.</p>
      <a href={FINANCE_URL} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-semibold text-sky-400 hover:text-sky-300">
        Abrir Master Finanzas
      </a>
    </Card>
  </>
);
