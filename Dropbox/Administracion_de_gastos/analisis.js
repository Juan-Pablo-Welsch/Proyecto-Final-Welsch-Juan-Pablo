// analisis.js - ZorWel Analytics Pro (Estructura Separada)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
// 🚨 Agregamos doc y getDoc a las importaciones
import { getFirestore, collection, query, where, getDocs, addDoc, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

const firebaseConfig = {
    apiKey: "AIzaSyCMLX7f_oLO-kxp5aQCGVz3VC124pQpJxQ",
    authDomain: "zorwel-gastos-mensuales.firebaseapp.com",
    projectId: "zorwel-gastos-mensuales",
    storageBucket: "zorwel-gastos-mensuales.firebasestorage.app",
    messagingSenderId: "770642369665",
    appId: "1:770642369665:web:dede4d3d980b084c304180"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

let graficoEvolucion = null, chartBarrasH = null, chartLineasSalud = null;

let familiaIdActual = null;
let rolUsuarioActual = 'admin';

const COLECCION = "movimientos";
const formatoMoneda = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

// =====================================================================
// 1. EL PATOVICA (Control de Acceso SaaS)
// =====================================================================
onAuthStateChanged(auth, async (user) => {
    if (user) {
        const emailLimpio = user.email.toLowerCase().trim();
        familiaIdActual = user.uid;
        rolUsuarioActual = 'admin';

        try {
            // 1. ¿Es invitado (esposa/hijo) o es dueño de la casa?
            const invitacionRef = doc(db, "invitaciones", emailLimpio);
            const invitacionSnap = await getDoc(invitacionRef);
            
            if (invitacionSnap.exists()) {
                familiaIdActual = invitacionSnap.data().familia_id;
                rolUsuarioActual = invitacionSnap.data().rol;
            }

            // 2. Control de Menores (El hijo no ve las finanzas globales de la casa)
            if (rolUsuarioActual === 'dependiente') {
                await Swal.fire({
                    icon: 'info',
                    title: 'Área Restringida',
                    text: 'El panel de análisis es solo para los administradores de la casa.',
                    confirmButtonText: 'Volver a mi Billetera',
                    confirmButtonColor: '#1D4ED8',
                    allowOutsideClick: false,
                    allowEscapeKey: false
                });
                window.location.href = "index.html";
                return; // Corta la ejecución acá
            }

            // 3. Verificamos la Suscripción de la Casa (El Muro de Pago)
            const familiaRef = doc(db, "familias", familiaIdActual);
            const familiaSnap = await getDoc(familiaRef);

            if (familiaSnap.exists() && familiaSnap.data().es_pro === true) {
                // 🟢 LA CASA PAGÓ (o son ustedes): Pasa directo al análisis
                console.log("💎 Usuario PRO detectado. Cargando Análisis...");
                const hoy = new Date();
                const hace4 = new Date(hoy.getFullYear(), hoy.getMonth() - 3, 1);
                document.getElementById('fecha-desde').value = `${hace4.getFullYear()}-${String(hace4.getMonth() + 1).padStart(2, '0')}`;
                document.getElementById('fecha-hasta').value = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
                
                // Ejecutamos tu motor principal
                ejecutarAnalisisAvanzado(); 
            } else {
                // 🔴 LA CASA ES FREE: Salta el candado
                // 🔴 LA CASA ES FREE: Salta el candado con fondo difuminado
                Swal.fire({
                    icon: 'warning',
                    title: '💎 ZorWel Análisis Pro',
                    html: `
                        <p class="text-sm text-gray-600 dark:text-gray-300 mb-4">Descubrí tus gastos invisibles y tu score financiero.</p>
                        <div class="bg-blue-50 dark:bg-slate-700 border border-blue-200 dark:border-slate-600 p-3 rounded-lg text-left text-sm">
                            <p class="font-bold text-blue-800 dark:text-blue-300 mb-1">Pasate a Premium para desbloquear:</p>
                            <ul class="text-blue-700 dark:text-blue-200 list-disc list-inside">
                                <li>Gráficos de Evolución Financiera</li>
                                <li>Gestión Familiar (Cuentas compartidas)</li>
                                <li>Alertas de Vencimiento de Boletas</li>
                            </ul>
                        </div>
                    `,
                    confirmButtonText: '🚀 Ver Suscripción',
                    confirmButtonColor: '#1D4ED8',
                    showCancelButton: true,
                    cancelButtonText: 'Volver al Inicio',
                    cancelButtonColor: '#64748b',
                    allowOutsideClick: false,
                    allowEscapeKey: false,
                    // 👇 ACÁ ESTÁ LA MAGIA DEL BLUR PREMIUM 👇
                    backdrop: `
                        rgba(15, 23, 42, 0.6)
                        backdrop-filter: blur(8px)
                        -webkit-backdrop-filter: blur(8px)
                    `
                }).then((result) => {
                    if (result.isConfirmed) {
                        window.open("https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_plan_id=9c1ac7363ca448a98c8a212de92028a8", "_blank");
                        window.location.href = "index.html"; 
                    } else {
                        window.location.href = "index.html"; 
                    }
                });
            }
        } catch (error) {
            console.error("Error validando accesos:", error);
            window.location.href = "index.html";
        }
    } else {
        // No está logueado, lo mandamos al index
        window.location.href = "index.html";
    }
});

// =====================================================================
// 2. MOTOR PRINCIPAL
// =====================================================================
async function ejecutarAnalisisAvanzado() {
    const desde = document.getElementById('fecha-desde').value;
    const hasta = document.getElementById('fecha-hasta').value;
    const textoBusqueda = document.getElementById('filtro-texto').value.toLowerCase().trim();

    if (!desde || !hasta) return;
    const listaMeses = generarRangoMeses(desde, hasta);
    
    let totalCantidad = 0, totalEgreso = 0, totalIngreso = 0;
    const egresosPorCategoria = {}; 
    const dataFinal = {};
    listaMeses.forEach(m => dataFinal[m] = { ingresos: 0, egresos: 0 });

    try {
        const q = query(
            collection(db, COLECCION),
            where("uid", "==", familiaIdActual),
            where("mes_ref", "in", listaMeses)
        );

        const snap = await getDocs(q);
        
        snap.forEach(doc => {
            const d = doc.data();
            const monto = parseFloat(d.monto) || 0;
            const coincide = textoBusqueda === "" || d.categoria.toLowerCase().includes(textoBusqueda) || d.detalle.toLowerCase().includes(textoBusqueda);

            if (coincide && dataFinal[d.mes_ref]) {
                totalCantidad++;
                if (d.tipo === 'egreso') {
                    dataFinal[d.mes_ref].egresos += monto;
                    totalEgreso += monto;
                    egresosPorCategoria[d.categoria] = (egresosPorCategoria[d.categoria] || 0) + monto;
                } else {
                    dataFinal[d.mes_ref].ingresos += monto;
                    totalIngreso += monto;
                }
            }
        });

        // 1. UI Básica y Costo Diario (En la tarjeta de arriba)
        document.getElementById('stats-cantidad').textContent = totalCantidad;
        document.getElementById('stats-dinero-egreso').textContent = formatoMoneda.format(totalEgreso);
        document.getElementById('stats-dinero-ingreso').textContent = formatoMoneda.format(totalIngreso);
        
        const diasEnRango = listaMeses.length * 30;
        const costoDiario = totalEgreso / (diasEnRango || 1);
        const elCosto = document.getElementById('costo-diario');
        if(elCosto) elCosto.textContent = formatoMoneda.format(costoDiario);

        // 2. Gráficos y Lógica
        dibujarGraficoEvolucion(listaMeses, dataFinal);
        dibujarTop5Horizontal(egresosPorCategoria);
        dibujarCurvaSalud(listaMeses, dataFinal);
        actualizarRatioAhorro(totalIngreso, totalEgreso);
        
        // 3. Inteligencia Separada (Alertas vs Insights)
        analizarTendencias(listaMeses); // Va al id="contenedor-alertas"
        ejecutarPsicologiaFinanciera(listaMeses, totalIngreso, totalEgreso, snap); // Va al id="contenedor-insights"

    } catch (e) { console.error(e); }
}

// =====================================================================
// 3. PSICOLOGÍA FINANCIERA (Insights separados)
// =====================================================================
// =====================================================================
// 3. PSICOLOGÍA FINANCIERA (Insights en Tarjetas)
// =====================================================================
function ejecutarPsicologiaFinanciera(labels, ingTotal, egrTotal, snap) {
    const contenedor = document.getElementById('contenedor-insights');
    if (!contenedor) return;

    let html = '';
    let conteoCategorias = {}, totalEsenciales = 0, totalInvisibles = 0;
    let gastosPorDiaSemana = [0,0,0,0,0,0,0];
    const esenciales = ['SUPERMERCADO', 'NAFTA', 'ALQUILER', 'LUZ', 'GAS', 'AGUA', 'INTERNET', 'FARMACIA'];

    snap.forEach(doc => {
        const d = doc.data();
        const m = parseFloat(d.monto) || 0;
        if (d.tipo === 'egreso') {
            conteoCategorias[d.categoria] = (conteoCategorias[d.categoria] || 0) + 1;
            const fechaPartes = d.fecha.split('-');
            if(fechaPartes.length === 3) {
                const f = new Date(fechaPartes[0], fechaPartes[1] - 1, fechaPartes[2]);
                gastosPorDiaSemana[f.getDay()] += m;
            }
            if (esenciales.includes(d.categoria.toUpperCase())) totalEsenciales += m;
            if (m < 10000 || ['KIOSCO', 'APPS', 'DELIVERY'].includes(d.categoria.toUpperCase())) totalInvisibles += m;
        }
    });

    // Tarjeta: Impacto Real
    const porcGastado = ingTotal > 0 ? (egrTotal / ingTotal) * 100 : 0;
    html += `
        <div class="p-4 bg-gray-50 dark:bg-slate-700 rounded-xl border border-gray-100 dark:border-gray-600 shadow-sm flex flex-col justify-center">
            <p class="font-bold text-gray-400 uppercase text-[10px] mb-1">Impacto Real</p>
            <p class="text-sm dark:text-gray-200">Gastaste el <b class="text-primary text-lg">${porcGastado.toFixed(1)}%</b> de tu ingreso.</p>
        </div>
    `;

    // Tarjeta: Gastos Invisibles
    if (totalInvisibles > 0) {
        html += `
            <div class="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl shadow-sm flex flex-col justify-center">
                <p class="font-bold text-amber-700 dark:text-amber-500 uppercase text-[10px] mb-1">💣 Gastos Invisibles</p>
                <p class="text-sm dark:text-gray-200">Suman <b class="text-amber-600 dark:text-amber-400 text-lg">${formatoMoneda.format(totalInvisibles)}</b> en hormigas.</p>
            </div>
        `;
    }

    // Tarjeta: Día Peligroso
    const diasN = ["Domingos", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábados"];
    const diaMaxIndex = gastosPorDiaSemana.indexOf(Math.max(...gastosPorDiaSemana));
    if (Math.max(...gastosPorDiaSemana) > 0) {
        html += `
            <div class="p-4 bg-gray-50 dark:bg-slate-700 rounded-xl border border-gray-100 dark:border-gray-600 shadow-sm flex flex-col justify-center">
                <p class="font-bold text-gray-400 uppercase text-[10px] mb-1">📅 Día Peligroso</p>
                <p class="text-sm dark:text-gray-200">Los <b class="text-danger text-lg">${diasN[diaMaxIndex]}</b> es cuando más gastás.</p>
            </div>
        `;
    }

    // Tarjetas: Hábitos Detectados
    for (const cat in conteoCategorias) {
        if (conteoCategorias[cat] >= 8) {
            html += `
            <div class="flex items-center gap-3 p-4 bg-red-50 dark:bg-red-900/10 rounded-xl border border-red-100 dark:border-red-900/50 shadow-sm">
                <span class="text-2xl">⚠️</span>
                <div>
                    <p class="font-bold text-red-700 dark:text-red-400 text-xs uppercase">Hábito: ${cat}</p>
                    <p class="text-red-600 dark:text-red-500 text-[10px] mt-1">${conteoCategorias[cat]} transacciones registradas.</p>
                </div>
            </div>`;
        }
    }

    contenedor.innerHTML = html;
}

async function analizarTendencias(meses) {
    const contenedor = document.getElementById('contenedor-alertas');
    if (!contenedor || meses.length < 2) return;
    const actual = meses[meses.length - 1];
    const anterior = meses[meses.length - 2];
    const q = query(
        collection(db, COLECCION),
        where("uid", "==", familiaIdActual),
        where("mes_ref", "in", [actual, anterior])
    );
    const snap = await getDocs(q);
    const stats = {};
    [actual, anterior].forEach(m => stats[m] = {});
    snap.forEach(doc => {
        const d = doc.data();
        if (d.tipo === 'egreso') {
            if (!stats[d.mes_ref][d.categoria]) stats[d.mes_ref][d.categoria] = { monto: 0 };
            stats[d.mes_ref][d.categoria].monto += parseFloat(d.monto);
        }
    });
    let html = "";
    for (const cat in stats[actual]) {
        const montoActual = stats[actual][cat].monto;
        const montoAnterior = (stats[anterior][cat] && stats[anterior][cat].monto) || 0;
        if (montoAnterior > 0) {
            const incremento = ((montoActual - montoAnterior) / montoAnterior) * 100;
            if (incremento >= 15) {
                html += `
                <div class="p-3 bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 rounded-r-lg mb-2 text-[11px] shadow-sm">
                    <div class="flex justify-between font-bold dark:text-red-400"><span>${cat}</span><span>+${incremento.toFixed(0)}%</span></div>
                    <p class="mt-1 text-gray-600 dark:text-gray-400">Gastaste ${formatoMoneda.format(montoActual - montoAnterior)} más.</p>
                </div>`;
            }
        }
    }
    contenedor.innerHTML = html || '<p class="text-[11px] text-green-500 font-medium py-2">✅ Sin fugas detectadas este mes.</p>';
}

// =====================================================================
// 4. GRÁFICOS
// =====================================================================
function getC() { return document.documentElement.classList.contains('dark') ? '#94a3b8' : '#64748b'; }

function dibujarGraficoEvolucion(labels, datos) {
    const ctx = document.getElementById('graficoEvolucion');
    if (!ctx) return;
    if (graficoEvolucion) graficoEvolucion.destroy();
    graficoEvolucion = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label: 'Ingresos', data: labels.map(l => datos[l].ingresos), backgroundColor: '#059669', borderRadius: 5 },
                { label: 'Egresos', data: labels.map(l => datos[l].egresos), backgroundColor: '#EF4444', borderRadius: 5 }
            ]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: getC() } }, y: { ticks: { color: getC() }, beginAtZero: true } }, plugins: { legend: { labels: { color: getC() } } } }
    });
}

function dibujarTop5Horizontal(datosPorCategoria) {
    const ctx = document.getElementById('graficoBarrasHorizontal');
    if (!ctx) return;
    if (chartBarrasH) chartBarrasH.destroy();
    const sortedCats = Object.keys(datosPorCategoria).sort((a, b) => datosPorCategoria[b] - datosPorCategoria[a]).slice(0, 5);
    chartBarrasH = new Chart(ctx, {
        type: 'bar',
        data: { labels: sortedCats, datasets: [{ label: 'Pesos ($)', data: sortedCats.map(c => datosPorCategoria[c]), backgroundColor: '#6366f1', borderRadius: 8 }] },
        options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: getC() } }, y: { ticks: { color: getC() } } }, plugins: { legend: { display: false } } }
    });
}

function dibujarCurvaSalud(labels, datos) {
    const ctx = document.getElementById('graficoLineasSalud');
    if (!ctx) return;
    if (chartLineasSalud) chartLineasSalud.destroy();
    const superavitData = labels.map(m => datos[m].ingresos - datos[m].egresos);
    chartLineasSalud = new Chart(ctx, {
        type: 'line',
        data: { labels: labels, datasets: [{ label: 'Superávit', data: superavitData, borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', fill: true, tension: 0.4 }] },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { color: getC() } }, y: { ticks: { color: getC() } } }, plugins: { legend: { display: false } } }
    });
}

function actualizarRatioAhorro(ing, egr) {
    const ratio = ing > 0 ? ((ing - egr) / ing) * 100 : 0;
    const b = document.getElementById('ratio-ahorro');
    
    if(b) {
        b.textContent = `Ahorro: ${ratio.toFixed(1)}%`;
        
        // Asignamos colores diferentes según el porcentaje y sumamos el dark mode
        if (ratio > 20) {
            b.className = "text-xs font-black px-3 py-1 rounded-full uppercase bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400";
        } else if (ratio > 0) {
            b.className = "text-xs font-black px-3 py-1 rounded-full uppercase bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400";
        } else {
            b.className = "text-xs font-black px-3 py-1 rounded-full uppercase bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";
        }
    }
}

// =====================================================================
// 5. AUXILIARES E INYECTOR
// =====================================================================
function generarRangoMeses(inicio, fin) {
    let start = new Date(inicio + '-02');
    let end = new Date(fin + '-02');
    const meses = [];
    while (start <= end) {
        meses.push(`${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`);
        start.setMonth(start.getMonth() + 1);
    }
    return meses;
}

document.getElementById('btn-ejecutar-analisis')?.addEventListener('click', ejecutarAnalisisAvanzado);
window.addEventListener('themeChanged', () => { if (graficoEvolucion) ejecutarAnalisisAvanzado(); });