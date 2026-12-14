-- Esquema SQL para Marobel Studio en Supabase (PostgreSQL)
-- Ejecuta este script completo en Supabase -> SQL Editor -> New Query

CREATE TABLE IF NOT EXISTS public.clientes (
  id TEXT PRIMARY KEY,
  member_number BIGSERIAL UNIQUE,
  nombre TEXT NOT NULL,
  cedula TEXT NOT NULL UNIQUE,
  celular TEXT NOT NULL UNIQUE,
  fecha_nacimiento TEXT NOT NULL,
  birth_day SMALLINT NOT NULL CHECK (birth_day >= 1 AND birth_day <= 31),
  birth_month SMALLINT NOT NULL CHECK (birth_month >= 1 AND birth_month <= 12),
  birth_year INTEGER,
  corazones SMALLINT NOT NULL DEFAULT 0 CHECK (corazones >= 0 AND corazones <= 10),
  tarjetas_completadas INTEGER NOT NULL DEFAULT 0 CHECK (tarjetas_completadas >= 0),
  ultimo_anio_regalo_cumpleanos INTEGER,
  last_heart_awarded_at BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clientes_birth_month
  ON public.clientes (birth_month, birth_day);

CREATE INDEX IF NOT EXISTS idx_clientes_updated_at
  ON public.clientes (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.movimientos (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  cliente_nombre TEXT NOT NULL,
  delta SMALLINT NOT NULL CHECK (delta IN (-1, 1)),
  servicio TEXT,
  corazones_despues SMALLINT NOT NULL CHECK (corazones_despues >= 0 AND corazones_despues <= 10),
  nota TEXT,
  admin_actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_movimientos_cliente
  ON public.movimientos (cliente_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_movimientos_created
  ON public.movimientos (created_at DESC);

CREATE TABLE IF NOT EXISTS public.canjes (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  cliente_nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('premio_5_corazones', 'premio_10_corazones', 'regalo_cumpleanos')),
  descripcion_premio TEXT NOT NULL,
  anio INTEGER NOT NULL,
  tarjetas_completadas_despues INTEGER NOT NULL,
  admin_actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_canjes_cliente
  ON public.canjes (cliente_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_canjes_created
  ON public.canjes (created_at DESC);

CREATE TABLE IF NOT EXISTS public.spa_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  spa_name TEXT NOT NULL,
  reward_5_hearts TEXT NOT NULL,
  reward_birthday TEXT NOT NULL,
  whatsapp_number TEXT NOT NULL DEFAULT '',
  services_json JSONB NOT NULL,
  admin_email TEXT NOT NULL,
  admin_pin_hash TEXT,
  whatsapp_template_welcome TEXT NOT NULL DEFAULT '',
  whatsapp_template_birthday TEXT NOT NULL DEFAULT '',
  whatsapp_template_reminder TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.spa_config (
  id,
  spa_name,
  reward_5_hearts,
  reward_birthday,
  whatsapp_number,
  services_json,
  admin_email,
  admin_pin_hash,
  whatsapp_template_welcome,
  whatsapp_template_birthday,
  whatsapp_template_reminder,
  updated_at
) VALUES (
  1,
  'Marobel Studio',
  'Servicio de Manicure Spa o 50% de descuento en tu ritual favorito',
  'Ritual facial hidratante express de cortesía en tu mes especial',
  '',
  '["Uñas","Cabello","Cejas","Pestañas","Limpieza Facial","Masaje","Makeup"]'::jsonb,
  'adridel2300@gmail.com',
  NULL,
  '¡Bienvenida a {spaName}, {nombre}! Ya está activa tu tarjeta digital de fidelidad. Con cada visita sumas un corazón y al completar 10 recibes: {reward}. ¡Te esperamos pronto!',
  '¡Feliz cumpleaños, {nombre}! En {spaName} queremos celebrar contigo tu mes especial. Tienes disponible tu regalo de cumpleaños: {reward}. Escríbenos para agendar tu cita y consentirte.',
  'Hola {nombre}, gracias por preferir {spaName}. ¡Te esperamos pronto!',
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  services_json = COALESCE(public.spa_config.services_json, '["Uñas","Cabello","Cejas","Pestañas","Limpieza Facial","Masaje","Makeup"]'::jsonb);

-- Seguridad: activar RLS sin acceso directo público desde el navegador;
-- únicamente las Netlify Functions / backend con service_role leen y escriben datos.
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canjes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spa_config ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
