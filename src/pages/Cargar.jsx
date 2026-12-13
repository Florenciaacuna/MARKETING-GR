import { useState, useRef, useEffect } from 'react'
import { analizar, guardar, correrCruce, nutrirConIA, totales, TIPOS } from '../lib/cargar'
import { Aviso, Tarjeta } from '../components/ui'

export default function Cargar() {
  const [items, setItems] = useState([])        // archivos analizados
  const [over, setOver] = useState(false)
  const [estado, setEstado] = useState('')      // texto de avance
  const [trabajando, setTrabajando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [error, setError] = useState('')
  const [tot, setTot] = useState(null)
  const [nutriendo, setNutriendo] = useState(false)   // estado del botón IA
  const [nutriMsg, setNutriMsg] = useState('')         // feedback del botón IA
  const input = useRef()

  const refrescar = () => totales().then(setTot).catch(() => {})
  useEffect(() => { refrescar() }, [])

  async function agregar(files) {
    setError(''); setResultado(null)
    const nuevos = []
    for (const f of files) {
      setEstado(`Leyendo ${f.name}…`)
      try { nuevos.push(await analizar(f)) } catch (e) { nuevos.push({ file: f, tipo: null, filas: 0, registros: [], error: e.message }) }
    }
    setEstado('')
    setItems(v => [...v, ...nuevos])
  }

  async function procesar() {
    setTrabajando(true); setError(''); setResultado(null)
    try {
      // primero leads, al final preventas
      const orden = [...items].filter(i => i.tipo).sort((a, b) => (a.tipo === 'preventas') - (b.tipo === 'preventas'))
      for (const it of orden) {
        await guardar(it, (n, t) => setEstado(`Guardando ${it.file.name}: ${n.toLocaleString('es-AR')} de ${t.toLocaleString('es-AR')}`))
      }
      setEstado('Cruzando leads con preventas… (puede tardar unos segundos)')
      setResultado(await correrCruce())
      setItems([])
      refrescar()
    } catch (e) { setError(e.message) }
    setEstado(''); setTrabajando(false)
  }

  async function soloCruzar() {
    setTrabajando(true); setError(''); setResultado(null); setEstado('Cruzando leads con preventas…')
    try { setResultado(await correrCruce()) } catch (e) { setError(e.message) }
    setEstado(''); setTrabajando(false)
  }

  // Botón "Nutrir con IA" — dispara el pipeline de n8n en segundo plano
  async function nutrirIA() {
    setNutriendo(true); setNutriMsg(''); setError('')
    try {
      await nutrirConIA()
      setNutriMsg('Pipeline iniciado. En unos minutos se corregirán orígenes y se completarán teléfonos y mails faltantes.')
    } catch (e) {
      setNutriMsg('No se pudo iniciar el pipeline. Verificá que el webhook de n8n esté activo.')
    }
    setNutriendo(false)
  }

  const validos = items.filter(i => i.tipo)
  const pct = resultado && resultado.preventas - resultado.internas > 0
    ? Math.round(1000 * resultado.vinculadas_digital / (resultado.preventas - resultado.internas)) / 10 : null

  return (
    <div style={{ maxWidth: 900 }}>
      <div className="grid grid-cols-5 gap-3 mb-4">
        <Tarjeta titulo="Leads Celer" valor={tot ? tot.celer.toLocaleString('es-AR') : '…'} detalle="en la base" />
        <Tarjeta titulo="Leads Derivado" valor={tot ? tot.derivado.toLocaleString('es-AR') : '…'} detalle="en la base" />
        <Tarjeta titulo="Conversaciones Darwin" valor={tot ? (tot.darwin ?? 0).toLocaleString('es-AR') : '…'} detalle="en la base" />
        <Tarjeta titulo="Ingresos turnera" valor={tot ? (tot.turnera ?? 0).toLocaleString('es-AR') : '…'} detalle="visitas a salones" />
        <Tarjeta titulo="Preventas" valor={tot ? tot.preventas.toLocaleString('es-AR') : '…'} detalle="en la base" />
      </div>

      <div className={`dropzone ${over ? 'active' : ''} ${items.length ? 'filled' : ''}`}
        onClick={() => input.current.click()}
        onDragOver={e => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); agregar([...e.dataTransfer.files]) }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>Arrastrá acá los reportes o hacé clic para elegirlos</div>
        <div style={{ fontSize: 11, color: '#7a9a72', marginTop: 4 }}>Celer (Leads por Facilitadores) · Derivado · Darwin (conversaciones) · Turnera (ingresos a salones) · PV Vinculadas — se detecta solo cuál es cada uno. Podés subir varios a la vez.</div>
        <input ref={input} type="file" multiple accept=".xls,.xlsx,.csv,.txt" style={{ display: 'none' }}
          onChange={e => { agregar([...e.target.files]); e.target.value = '' }} />
      </div>

      {items.length > 0 && (
        <div className="card mt-4">
          <table className="dark-table">
            <thead><tr><th>Archivo</th><th>Reporte</th><th>Registros</th><th>Período</th><th></th></tr></thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td>{it.file.name}</td>
                  <td>{it.tipo ? <span className="badge badge-green">{TIPOS[it.tipo].nombre}</span> : <span className="badge badge-red">{it.error}</span>}</td>
                  <td>{it.tipo ? `${it.registros.length.toLocaleString('es-AR')} de ${it.filas.toLocaleString('es-AR')} filas` : '—'}</td>
                  <td>{it.desde ? `${it.desde} → ${it.hasta}` : '—'}</td>
                  <td><button className="btn-ghost" disabled={trabajando} onClick={() => setItems(v => v.filter((_, j) => j !== i))}>Quitar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="filter-bar mt-3">
            <button className="btn-primary" disabled={trabajando || !validos.length} onClick={procesar}>Cargar y cruzar</button>
            <span style={{ fontSize: 11, color: '#7a9a72' }}>Si un registro ya estaba cargado, se actualiza (no se duplica). Los vínculos confirmados o rechazados a mano no se tocan.</span>
          </div>
        </div>
      )}

      {estado && <div className="mt-4"><Aviso>{estado}</Aviso></div>}
      {error && <div className="mt-4"><Aviso tipo="error">{error}</Aviso></div>}

      {resultado && (
        <div className="mt-4">
          <Aviso tipo="ok">Cruce terminado. {pct != null && <>El <b>{pct}%</b> de las preventas (sin contar las internas) tiene un lead digital identificado.</>}</Aviso>
          <div className="grid grid-cols-3 gap-3 mt-3">
            <Tarjeta titulo="Preventas" valor={resultado.preventas} detalle={`${resultado.internas} internas excluidas`} />
            <Tarjeta titulo="Con lead digital" valor={resultado.vinculadas_digital} color="#B5E000" />
            <Tarjeta titulo="Con algún vínculo" valor={resultado.vinculadas} />
            <Tarjeta titulo="Para confirmar" valor={resultado.posibles} color="#f0a030" detalle="ver pestaña Confirmar" />
            <Tarjeta titulo="Sin vínculo" valor={resultado.sin_vinculo} color="#ef5350" />
            <Tarjeta titulo="Con ingreso a salón" valor={resultado.con_ingreso ?? 0} detalle="preventas que figuran en la turnera" />
            <Tarjeta titulo="Vinculadas por turnera" valor={resultado.via_turnera ?? 0} detalle="lead hallado a través del ingreso" />
            <Tarjeta titulo="Origen sin asignar" valor={resultado.origen_sin_asignar ?? 0} detalle="De Paso fuera de la turnera" />
          </div>
        </div>
      )}

      {/* ── Acciones secundarias ───────────────────────────────── */}
      <div className="mt-6" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <button className="btn-ghost" disabled={trabajando} onClick={soloCruzar}>
          Volver a cruzar sin cargar archivos
        </button>
        <span style={{ fontSize: 11, color: '#3a5230' }}>Útil después de corregir el catálogo de vendedores.</span>

        <div style={{ width: 1, height: 20, background: '#1e2d1a' }} />

        {/* ── BOTÓN NUTRIR CON IA ───────────────────────────────── */}
        <button
          className="btn-primary"
          disabled={nutriendo || trabajando}
          onClick={nutrirIA}
          style={{ background: nutriendo ? '#4a6a44' : '#B5E000', color: '#0d1a0b', fontWeight: 700, fontSize: 12 }}
        >
          {nutriendo ? '⏳ Iniciando pipeline IA…' : '✦ Nutrir información con IA'}
        </button>
        <span style={{ fontSize: 11, color: '#7a9a72' }}>
          Corrige orígenes mal asignados y completa teléfonos y mails faltantes usando IA.
        </span>
      </div>

      {nutriMsg && (
        <div className="mt-3">
          <Aviso tipo={nutriMsg.includes('No se pudo') ? 'error' : 'ok'}>{nutriMsg}</Aviso>
        </div>
      )}
    </div>
  )
}
