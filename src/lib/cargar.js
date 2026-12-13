// src/lib/cargar.js
import * as XLSX from 'xlsx'
import { supabase } from './supabase'
import {
  leadDesdeCeler, leadDesdeDerivado, leadDesdeDarwin,
  preventaDesdePV, ingresoDesdeTurnera,
  detectarReporte, leerDerivadoTexto,
} from './normalizar'
import { traerTodo } from './datos'

// ── Tipos expuestos a la UI ───────────────────────────────────────────────────
export const TIPOS = {
  celer:     { nombre: 'Leads Internet (Celer)' },
  derivado:  { nombre: 'Leads Derivado (CRM)' },
  darwin:    { nombre: 'Conversaciones Darwin' },
  preventas: { nombre: 'Preventas (PV Vinculadas)' },
  turnera:   { nombre: 'Ingresos a salones (Turnera)' },
}

// Clave de deduplicación por tipo (evita que Postgres falle con rows duplicadas en un mismo upsert)
const CLAVE_TIPO = {
  celer:     r => `${r.fuente}|${r.id_externo}`,
  derivado:  r => `${r.fuente}|${r.id_externo}`,
  darwin:    r => `${r.fuente}|${r.id_externo}`,
  preventas: r => `${r.marca}|${r.pv}`,
  turnera:   r => `${r.id_externo}`,
}

// ── Leer un archivo y devolver { tipo, filas, registros, desde, hasta } ──────
export async function analizar(file) {
  const nombre = file.name.toLowerCase()
  let filas = []

  if (nombre.endsWith('.csv') || nombre.endsWith('.txt')) {
    const texto = await file.text()
    if (/^sep=/i.test(texto.split('\n')[0])) {
      filas = leerDerivadoTexto(texto)
    } else {
      const wb = XLSX.read(texto, { type: 'string', cellDates: true })
      const ws = wb.Sheets[wb.SheetNames[0]]
      filas = XLSX.utils.sheet_to_json(ws, { defval: null })
    }
  } else {
    const buf = await file.arrayBuffer()
    const wb  = XLSX.read(buf, { type: 'array', cellDates: true })
    const ws  = wb.Sheets[wb.SheetNames[0]]
    filas = XLSX.utils.sheet_to_json(ws, { defval: null })
  }

  if (!filas.length) throw new Error('El archivo no tiene filas.')

  const tipo = detectarReporte(filas[0])
  if (!tipo) throw new Error('No se reconoce el tipo de reporte. Verificá que sea Celer, Derivado, Darwin, Preventas o Turnera.')

  const mapear = {
    celer:     leadDesdeCeler,
    derivado:  leadDesdeDerivado,
    darwin:    leadDesdeDarwin,
    preventas: preventaDesdePV,
    turnera:   ingresoDesdeTurnera,
  }[tipo]

  // Deduplicar por clave antes de subir — Postgres falla si un mismo upsert toca dos veces la misma fila
  const claveFn = CLAVE_TIPO[tipo]
  const porClave = new Map()
  for (const r of filas.map(mapear).filter(Boolean)) {
    porClave.set(claveFn(r), r)
  }
  const registros = [...porClave.values()]

  const fechas = registros.map(r => r.fecha).filter(Boolean).sort()
  const desde  = fechas[0]?.slice(0, 10) ?? null
  const hasta  = fechas[fechas.length - 1]?.slice(0, 10) ?? null

  return { file, tipo, filas: filas.length, registros, desde, hasta }
}

// ── Guardar en Supabase (upsert) ─────────────────────────────────────────────
const TABLA = {
  celer:     'leads',
  derivado:  'leads',
  darwin:    'leads',
  preventas: 'preventas',
  turnera:   'ingresos_salon',
}
const CONFLICT = {
  celer:     'fuente,id_externo',
  derivado:  'fuente,id_externo',
  darwin:    'fuente,id_externo',
  preventas: 'marca,pv',
  turnera:   'id_externo',
}

export async function guardar(item, onProgress) {
  const { tipo, registros } = item
  const tabla    = TABLA[tipo]
  const conflict = CONFLICT[tipo]
  const LOTE     = 400   // lotes más chicos = menos chance de timeout

  for (let i = 0; i < registros.length; i += LOTE) {
    const lote = registros.slice(i, i + LOTE)
    let error
    if (conflict) {
      ;({ error } = await supabase.from(tabla).upsert(lote, { onConflict: conflict, ignoreDuplicates: false }))
      // Si falla por constraint faltante, hacer insert ignorando duplicados
      if (error && error.message.includes('no unique or exclusion constraint')) {
        ;({ error } = await supabase.from(tabla).insert(lote, { ignoreDuplicates: true }))
      }
    } else {
      ;({ error } = await supabase.from(tabla).insert(lote, { ignoreDuplicates: true }))
    }
    if (error) throw new Error(`Error al guardar en ${tabla}: ${error.message}`)
    if (onProgress) onProgress(Math.min(i + LOTE, registros.length), registros.length)
  }
}

// ── Ejecutar cruce via Supabase RPC ──────────────────────────────────────────
export async function correrCruce() {
  const { data, error } = await supabase.rpc('ejecutar_cruce')
  if (error) throw new Error(`Error al cruzar: ${error.message}`)
  return data
}

// ── Totales para los indicadores de cabecera ─────────────────────────────────
export async function totales() {
  const [leads, prevs, turnera] = await Promise.all([
    supabase.from('leads').select('fuente', { count: 'exact', head: false }),
    supabase.from('preventas').select('pv', { count: 'exact', head: true }),
    supabase.from('ingresos_salon').select('id_externo', { count: 'exact', head: true }),
  ])

  const porFuente = {}
  for (const r of (leads.data || [])) {
    porFuente[r.fuente] = (porFuente[r.fuente] || 0) + 1
  }

  return {
    celer:     porFuente['celer']    ?? 0,
    derivado:  porFuente['derivado'] ?? 0,
    darwin:    porFuente['darwin']   ?? 0,
    preventas: prevs.count           ?? 0,
    turnera:   turnera.count         ?? 0,
  }
}

// ── Enriquecer leads con IA (MKT-01 en n8n) ──────────────────────────────────
export async function nutrirConIA() {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 300000)
  try {
    const res = await fetch('https://finanzasgr.app.n8n.cloud/webhook/mkt-nutrir-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trigger: 'manual', ts: Date.now() }),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`Error al enriquecer: ${res.status}`)
  } finally {
    clearTimeout(timer)
  }
}

// ── Resumen del último cruce ──────────────────────────────────────────────────
export async function resumen() {
  const { data, error } = await supabase.from('resumen_cruce').select('*').single()
  if (error || !data) return null
  return data
}
