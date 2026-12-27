'use client';

import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Clases del contenedor (márgenes, flex): el campo conserva las suyas. */
  wrapClassName?: string;
};

/** Campo de contraseña con ojito para verla u ocultarla. Siempre parte oculta. */
export const PasswordInput: React.FC<Props> = ({ className = '', wrapClassName = '', ...props }) => {
  const [visible, setVisible] = useState(false);
  const label = visible ? 'Ocultar contraseña' : 'Ver contraseña';
  return (
    <div className={`relative ${wrapClassName}`}>
      <input {...props} type={visible ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${className} w-full pr-11 [&::-ms-reveal]:hidden`} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        title={label}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-200 focus-visible:outline-2 focus-visible:outline-current"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
};
