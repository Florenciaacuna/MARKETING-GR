import { useState, useEffect, useCallback, useMemo } from 'react'
import * as XLSX from 'xlsx'
import { supabase, traerTodo, valoresUnicos, limpiarBusqueda } from '../lib/datos'
import { PESTANAS_VINCULOS, COLUMNAS_VINCULOS, FILTROS_VINCULOS, POR_PAGINA } from '../lib/config'
import { EstadoBadge, Paginador, Cargando, Aviso, fmtFecha, usuarioDe } from '../components/ui'
import Detalle from '../components/Detalle'
import { nutrirConIA } from '../lib/cargar'

const LS = 'gr_cols_vinculos'
const leerCols = () => { try { return JSON.parse(localStorage.getItem(LS)) } catch { return null } }

export default function Vinculos({ session }) {
  const [pestana, setPestana] = useState('todas')
  const [filtros, setFiltros] = useState({})
  const [busqueda, setBusqueda] = useState('')
  const [pagina, setPagina] = useState(1)
  const [filas, setFilas] = useState([])
  const [total, setTotal] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [opciones, setOpciones] = useState({})
  const [conteos, setConteos] = useState({})
  const [visibles, setVisibles] = useState(() => leerCols() || COLUMNAS_VINCULOS.filter(c => c.visible).map(c => c.campo))
  const [verCols, setVerCols] = useState(false)
  const [abierta, setAbierta] = useState(null)
  const [version, setVersion] = useState(0)
  const [mejorando, setMejorando] = useState(false)
  const [msgMejora, setMsgMejora] = useState('')

  async function mejorarCruce() {
    setMejorando(true); setMsgMejora('Buscando información faltante en leads sin vínculo…')
    try {
      // nutrirConIA ya incluye un wait de 30s y luego ejecuta el cruce automáticamente
      await nutrirConIA()
      setMsgMejora('¡Listo! Actualizando tabla…')
      setVersion(v => v + 1)
    } catch (e) {
      setMsgMejora('Error: ' + e.message)
    }
    setMejorando(false)
  }

  const columnas = COLUMNAS_VINCULOS.filter(c => visibles.includes(c.campo))

  // opciones de los filtros y conteo por estado (una sola vez, y al recargar)
  useEffect(() => {
    const campos = [...FILTROS_VINCULOS.map(f => f.campo), 'estado']
    traerTodo(() => supabase.from('preventas_estado').select(campos.join(',')).order('id'))
      .then(rows => {
        const o = {}; FILTROS_VINCULOS.forEach(f => { o[f.campo] = valoresUnicos(rows, f.campo) })
        setOpciones(o)
        const c = { todas: rows.length }; rows.forEach(r => { c[r.estado] = (c[r.estado] || 0) + 1 })
        setConteos(c)
      }).catch(e => setError(e.message))
  }, [version])

  const aplicar = useCallback(q => {
    const est = PESTANAS_VINCULOS.find(p => p.id === pestana)?.estados
    if (est) q = q.in('estado', est)
    for (const [campo, v] of Object.entries(filtros)) if (v) q = q.eq(campo, v)
    const b = limpiarBusqueda(busqueda)
    if (b) q = q.or(`nombre.ilike.%${b}%,pv.ilike.%${b}%,dni.ilike.%${b}%,vendedor.ilike.%${b}%`)
    return q
  }, [pestana, filtros, busqueda])

  useEffect(() => {
    let vivo = true
    setCargando(true); setError('')
    const t = setTimeout(async () => {
      const { data, count, error } = await aplicar(supabase.from('preventas_estado').select('*', { count: 'exact' }))
        .order('fecha', { ascending: false }).order('id').range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1)
      if (!vivo) return
      if (error) setError(error.message); else { setFilas(data); setTotal(count ?? 0) }
      setCargando(false)
    }, busqueda ? 300 : 0)
    return () => { vivo = false; clearTimeout(t) }
  }, [aplicar, pagina, version])

  const cambiar = fn => { fn(); setPagina(1) }

  async function exportar() {
    const rows = await traerTodo(() => aplicar(supabase.from('preventas_estado').select('*')).order('fecha', { ascending: false }).order('id'))
    const hoja = rows.map(r => Object.fromEntries(columnas.map(c => [c.titulo, c.tipo === 'fecha' ? fmtFecha(r[c.campo]) : r[c.campo]])))
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hoja), 'Vínculos')
    XLSX.writeFile(wb, `vinculos_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const toggleCol = campo => setVisibles(v => {
    const n = v.includes(campo) ? v.filter(x => x !== campo) : [...v, campo]
    try { localStorage.setItem(LS, JSON.stringify(n)) } catch {}
    return n
  })

  return (
    <div>
      {/* Botón mejorar cruce — solo visible en pestaña sin_vinculo */}
      {pestana === 'sin_vinculo' && (
        <div className="card mb-4" style={{ padding: '20px 24px', borderColor: '#338ced', borderWidth: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, color: '#338ced', fontSize: 15, marginBottom: 4 }}>⟳ Generar cruce mejorado</div>
              <div style={{ fontSize: 12, color: '#7a9a72' }}>
                Enriquece los leads sin vínculo leyendo el campo Consulta con IA, luego vuelve a cruzar automáticamente para encontrar más coincidencias.
              </div>
              {msgMejora && <div style={{ fontSize: 12, color: '#B5E000', marginTop: 8 }}>{msgMejora}</div>}
            </div>
            <button
              style={{ background: '#338ced', color: '#fff', border: 'none', borderRadius: 8, padding: '12px 28px', fontSize: 14, fontWeight: 800, cursor: mejorando ? 'not-allowed' : 'pointer', opacity: mejorando ? 0.6 : 1, whiteSpace: 'nowrap', flexShrink: 0 }}
              disabled={mejorando} onClick={mejorarCruce}>
              {mejorando ? 'Mejorando…' : '⟳ Generar cruce mejorado'}
            </button>
          </div>
        </div>
      )}

      <div className="filter-bar" style={{ marginBottom: 12 }}>
        {PESTANAS_VINCULOS.map(p => (
          <button key={p.id} className={pestana === p.id ? 'btn-primary' : 'btn-ghost'}
            onClick={() => cambiar(() => setPestana(p.id))}>
            {p.label} <span style={{ opacity: .7, marginLeft: 4 }}>{conteos[p.id] ?? (p.estados ? conteos[p.estados[0]] : '') ?? ''}</span>
          </button>
        ))}
      </div>

      <div className="filter-bar" style={{ marginBottom: 12 }}>
        <input className="input-dark" style={{ width: 220 }} placeholder="Buscar cliente, PV, DNI, vendedor…" value={busqueda}
          onChange={e => cambiar(() => setBusqueda(e.target.value))} />
        {FILTROS_VINCULOS.map(f => (
          <select key={f.campo} className="input-dark" value={filtros[f.campo] || ''}
            onChange={e => cambiar(() => setFiltros(v => ({ ...v, [f.campo]: e.target.value })))}>
            <option value="">{f.titulo}: todos</option>
            {(opciones[f.campo] || []).map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        ))}
        <div className="filter-sep" />
        <button className="btn-ghost" onClick={() => setVerCols(v => !v)}>Columnas</button>
        <button className="btn-ghost" onClick={exportar}>Exportar Excel</button>
        <button className="btn-ghost" onClick={() => setVersion(v => v + 1)}>Actualizar</button>
      </div>

      {verCols && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="filter-bar">
            {COLUMNAS_VINCULOS.map(c => (
              <label key={c.campo} style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={visibles.includes(c.campo)} onChange={() => toggleCol(c.campo)} /> {c.titulo}
              </label>
            ))}
          </div>
        </div>
      )}

      {error && <Aviso tipo="error">{error}</Aviso>}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="dark-table">
          <thead><tr>{columnas.map(c => <th key={c.campo}>{c.titulo}</th>)}</tr></thead>
          <tbody>
            {filas.map(f => (
              <tr key={f.id} style={{ cursor: 'pointer' }} onClick={() => setAbierta(f)}>
                {columnas.map(c => (
                  <td key={c.campo}>
                    {c.tipo === 'estado' ? <EstadoBadge estado={f.estado} />
                      : c.tipo === 'fecha' ? fmtFecha(f[c.campo])
                      : (f[c.campo] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {cargando && <Cargando />}
        {!cargando && !filas.length && !error && <Cargando texto="No hay preventas con estos filtros." />}
      </div>
      <Paginador pagina={pagina} total={total} porPagina={POR_PAGINA} onCambiar={setPagina} />

      {abierta && <Detalle preventa={abierta} usuario={usuarioDe(session)}
        onCerrar={() => setAbierta(null)} onCambio={() => setVersion(v => v + 1)} />}
    </div>
  )
}
