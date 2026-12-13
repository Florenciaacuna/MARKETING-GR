import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/datos'
import { EstadoBadge, Cargando, Aviso, fmtFecha } from './ui'

// ── Panel lateral: todos los leads vinculados a una preventa ─────────
export default function Detalle({ preventa: p, usuario, onCerrar, onCambio }) {
  const [vincs, setVincs] = useState(null)
  const [msg, setMsg] = useState('')
  const [leadManual, setLeadManual] = useState('')
  const [tramite, setTramite] = useState(p.tramite_declarado || '')

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.from('vinculos_todos').select('*').eq('preventa_id', p.id)
      .order('es_principal', { ascending: false }).order('fecha_lead', { ascending: false })
    if (error) setMsg(error.message); else setVincs(data)
  }, [p.id])
  useEffect(() => { cargar() }, [cargar])

  async function llamar(fn, args, ok) {
    setMsg('')
    const { data, error } = await supabase.rpc(fn, args)
    if (error) { setMsg(error.message); return }
    setMsg(typeof ok === 'function' ? ok(data) : ok); await cargar(); onCambio()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 50, display: 'flex', justifyContent: 'flex-end' }} onClick={onCerrar}>
      <div style={{ width: 560, maxWidth: '100%', background: '#0d1a0d', borderLeft: '1px solid #253320', overflowY: 'auto', padding: 20 }} onClick={e => e.stopPropagation()}>
        <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 800 }}>{p.nombre || 'Sin nombre'}</div>
            <div style={{ fontSize: 11, color: '#7a9a72' }}>PV {p.pv} · {p.marca} · {fmtFecha(p.fecha)} · {p.vendedor || 'sin vendedor'} · {p.sucursal}</div>
          </div>
          <button className="btn-ghost" onClick={onCerrar}>Cerrar</button>
        </div>
        <div style={{ margin: '10px 0' }}><EstadoBadge estado={p.estado} /></div>
        <div style={{ fontSize: 11, color: '#7a9a72', marginBottom: 12 }}>
          DNI {p.dni || '—'} · Tel {(p.tels || []).join(', ') || '—'} · {p.email || 'sin email'}{p.conyuge ? ` · Cónyuge: ${p.conyuge}` : ''}
        </div>

        <div className="section-header"><h2>Leads vinculados</h2><span className="count-badge">{vincs?.length ?? '…'}</span></div>
        {!vincs ? <Cargando /> : !vincs.length ? <Aviso>Esta preventa no tiene leads vinculados.</Aviso> : vincs.map(v => (
          <div key={v.vinculo_id} className="card" style={{ marginBottom: 8, borderColor: v.es_principal ? 'rgba(181,224,0,.5)' : undefined }}>
            <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
              <div style={{ fontSize: 12, fontWeight: 700 }}>
                {v.sub_origen} <span style={{ color: '#7a9a72', fontWeight: 400 }}>· {v.origen} · {v.fuente}</span>
              </div>
              <div>
                {v.es_principal && <span className="badge badge-green" style={{ marginRight: 4 }}>Principal</span>}
                <span className={`badge ${v.nivel === 'seguro' ? 'badge-green' : v.nivel === 'probable' ? 'badge-blue' : 'badge-yellow'}`}>{v.nivel}</span>
                <span className={`badge ${v.estado === 'confirmado' ? 'badge-green' : v.estado === 'rechazado' ? 'badge-red' : 'badge-gray'}`} style={{ marginLeft: 4 }}>{v.estado}</span>
              </div>
            </div>
            <div style={{ fontSize: 11, color: '#7a9a72', marginTop: 4 }}>
              {v.nombre_lead || 'sin nombre'} · {fmtFecha(v.fecha_lead)} · regla: {v.regla} · trámite {v.tramite || '—'}
              {v.pagina ? ` · ${v.pagina}` : ''}{v.vendedor_lead ? ` · vendedor ${v.vendedor_lead}` : ''}
            </div>
            <div className="filter-bar" style={{ marginTop: 8 }}>
              {v.estado !== 'confirmado' && <button className="btn-primary" onClick={() => llamar('confirmar_vinculo', { p_vinculo: v.vinculo_id, p_usuario: usuario }, 'Vínculo confirmado')}>Confirmar</button>}
              {v.estado !== 'rechazado' && <button className="btn-ghost" onClick={() => llamar('rechazar_vinculo', { p_vinculo: v.vinculo_id, p_usuario: usuario }, 'Vínculo rechazado')}>Rechazar</button>}
            </div>
          </div>
        ))}

        <div className="section-header" style={{ marginTop: 16 }}><h2>Vincular a mano</h2></div>
        <div className="filter-bar">
          <input className="input-dark" placeholder="Nº de lead (id interno)" value={leadManual} onChange={e => setLeadManual(e.target.value)} />
          <button className="btn-ghost" disabled={!leadManual} onClick={() => llamar('vincular_manual', { p_preventa: p.id, p_lead: Number(leadManual), p_usuario: usuario }, 'Vinculado')}>Vincular</button>
        </div>
        <div className="section-header" style={{ marginTop: 16 }}><h2>Declarar Nº de trámite</h2></div>
        <div className="filter-bar">
          <input className="input-dark" placeholder="Nº de trámite del lead" value={tramite} onChange={e => setTramite(e.target.value)} />
          <button className="btn-ghost" disabled={!tramite} onClick={() => llamar('declarar_tramite', { p_preventa: p.id, p_tramite: tramite, p_usuario: usuario },
            n => n > 0 ? `Trámite encontrado y vinculado (${n})` : 'Trámite guardado, pero ese trámite todavía no está cargado')}>Declarar</button>
        </div>
        {msg && <div style={{ marginTop: 12 }}><Aviso>{msg}</Aviso></div>}
      </div>
    </div>
  )
}
