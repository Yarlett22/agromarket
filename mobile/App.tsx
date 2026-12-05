// AgroMarket Móvil — frontend nativo para Android y iPhone hecho con React Native (Expo).
// Consume el mismo API Gateway que la web: TLS + WAF + JWT RS256 de Keycloak.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  createApi, health, jwtInfo, loadServer, login, money, normalizeServer, saveServer,
  Notification, Order, Product, Session,
} from './src/api';

const C = { green: '#1F3B2D', green2: '#2E5641', cream: '#F4EFE3', terra: '#C8693F', ink: '#1B1B1B', muted: '#6B6B63', line: '#E2DCCD', ok: '#2E7D4F', err: '#B3261E' };
type Tab = 'catalogo' | 'pedidos' | 'cuenta';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Root />
    </SafeAreaProvider>
  );
}

function Root() {
  const [server, setServer] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [session, setSessionState] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const setSession = useCallback((s: Session | null) => { sessionRef.current = s; setSessionState(s); }, []);

  useEffect(() => { loadServer().then((s) => { setServer(s); setReady(true); }); }, []);

  if (!ready) return <Splash />;
  if (!server) return <ServerScreen onSaved={(s) => setServer(s)} />;
  if (!session) return <LoginScreen server={server} onLogin={setSession} onChangeServer={() => setServer(null)} />;
  return <Main server={server} session={session} getSession={() => sessionRef.current} setSession={setSession}
    onChangeServer={() => { setSession(null); setServer(null); }} />;
}

function Splash() {
  return <View style={[s.center, { backgroundColor: C.green }]}><ActivityIndicator color={C.cream} /></View>;
}

// ---------------- 1. Conexión con el servidor (API Gateway) ----------------
function ServerScreen({ onSaved }: { onSaved: (s: string) => void }) {
  const [value, setValue] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function connect() {
    const url = normalizeServer(value);
    if (!url) return;
    setBusy(true); setStatus(null);
    try {
      const h = await health(url);
      setStatus({ ok: true, text: `Conectado · ${h.tls} · WAF ${h.waf}` });
      await saveServer(url);
      setTimeout(() => onSaved(url), 700);
    } catch (e) {
      setStatus({ ok: false, text: 'No se pudo conectar. Revisa la dirección y que Docker esté corriendo en la laptop.' });
    } finally { setBusy(false); }
  }

  return (
    <SafeAreaView style={[s.flex, { backgroundColor: C.green }]}>
      <KeyboardAvoidingView style={[s.flex, s.pad]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={s.brand}>AgroMarket</Text>
          <Text style={s.brandSub}>Exportación agrícola segura · App móvil</Text>
          <Text style={s.label}>Dirección del servidor</Text>
          <TextInput style={s.inputDark} value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false}
            keyboardType="url" placeholder="xxxx.trycloudflare.com" placeholderTextColor="#9FB3A6" onSubmitEditing={connect} />
          <Text style={s.hintDark}>En la laptop ejecuta:  docker compose logs tunnel{'\n'}y copia la dirección https://….trycloudflare.com</Text>
          <Pressable style={[s.btn, { backgroundColor: C.terra, marginTop: 20 }]} onPress={connect} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Conectar</Text>}
          </Pressable>
          {status && <Text style={[s.status, { color: status.ok ? '#9BE3B4' : '#FFB4A8' }]}>{status.ok ? '🔒 ' : ''}{status.text}</Text>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ---------------- 2. Inicio de sesión con Keycloak ----------------
function LoginScreen({ server, onLogin, onChangeServer }: { server: string; onLogin: (s: Session) => void; onChangeServer: () => void }) {
  const [user, setUser] = useState('demo');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true); setError('');
    try { onLogin(await login(server, user.trim(), pass)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <SafeAreaView style={[s.flex, { backgroundColor: C.green }]}>
      <KeyboardAvoidingView style={[s.flex, s.pad]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={s.brand}>Ingresar</Text>
          <Text style={s.brandSub}>Identidad gestionada por Keycloak (OpenID Connect · JWT RS256)</Text>
          <Text style={s.label}>Usuario</Text>
          <TextInput style={s.inputDark} value={user} onChangeText={setUser} autoCapitalize="none" autoCorrect={false} />
          <Text style={s.label}>Contraseña</Text>
          <TextInput style={s.inputDark} value={pass} onChangeText={setPass} secureTextEntry onSubmitEditing={submit}
            placeholder="demo1234" placeholderTextColor="#9FB3A6" />
          <Pressable style={[s.btn, { backgroundColor: C.terra, marginTop: 20 }]} onPress={submit} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Ingresar</Text>}
          </Pressable>
          {!!error && <Text style={[s.status, { color: '#FFB4A8' }]}>{error}</Text>}
          <Pressable onPress={onChangeServer} style={{ marginTop: 28 }}>
            <Text style={s.hintDark}>Servidor: {server.replace(/^https:\/\//, '')} · cambiar</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ---------------- 3. App principal ----------------
function Main(props: { server: string; session: Session; getSession: () => Session | null; setSession: (s: Session | null) => void; onChangeServer: () => void }) {
  const { server, session, getSession, setSession } = props;
  const api = useMemo(() => createApi(server, getSession, setSession), [server, getSession, setSession]);
  const [tab, setTab] = useState<Tab>('catalogo');
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const notify = useCallback((text: string, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), 3500); }, []);

  return (
    <SafeAreaView style={[s.flex, { backgroundColor: C.green }]} edges={['top']}>
      <View style={s.header}>
        <Text style={s.headerTitle}>AgroMarket</Text>
        <Text style={s.headerUser}>🔒 {session.username}</Text>
      </View>
      <View style={[s.flex, { backgroundColor: C.cream }]}>
        {tab === 'catalogo' && <Catalog api={api} notify={notify} goOrders={() => setTab('pedidos')} />}
        {tab === 'pedidos' && <Orders api={api} />}
        {tab === 'cuenta' && <Account api={api} session={session} server={server} onLogout={() => setSession(null)} onChangeServer={props.onChangeServer} />}
        {toast && <View style={[s.toast, { backgroundColor: toast.ok ? C.green2 : C.err }]}><Text style={s.toastText}>{toast.text}</Text></View>}
      </View>
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff' }}>
        <View style={s.tabs}>
          {([['catalogo', '🛒', 'Catálogo'], ['pedidos', '📦', 'Pedidos'], ['cuenta', '👤', 'Cuenta']] as const).map(([k, icon, label]) => (
            <Pressable key={k} style={s.tab} onPress={() => setTab(k)}>
              <Text style={{ fontSize: 20 }}>{icon}</Text>
              <Text style={[s.tabLabel, tab === k && { color: C.terra, fontWeight: '700' }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaView>
  );
}

type Api = ReturnType<typeof createApi>;

function Catalog({ api, notify, goOrders }: { api: Api; notify: (t: string, ok?: boolean) => void; goOrders: () => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setProducts(await api.products()); } catch (e) { notify((e as Error).message, false); }
    finally { setLoading(false); }
  }, [api, notify]);
  useEffect(() => { load(); }, [load]);

  const add = (id: number, d: number) => setCart((c) => {
    const p = products.find((x) => x.id === id)!;
    const q = Math.max(0, Math.min(p.stock, (c[id] ?? 0) + d));
    const n = { ...c }; if (q) n[id] = q; else delete n[id]; return n;
  });
  const items = Object.entries(cart).map(([id, q]) => ({ product_id: Number(id), quantity: q }));
  const total = items.reduce((t, i) => t + i.quantity * (products.find((p) => p.id === i.product_id)?.price ?? 0), 0);

  async function checkout() {
    setSending(true);
    try {
      const o = await api.createOrder(items);
      setCart({});
      notify(`Pedido #${o.id} creado · evento enviado a NATS`);
      setTimeout(goOrders, 900);
    } catch (e) { notify((e as Error).message, false); }
    finally { setSending(false); }
  }

  return (
    <View style={s.flex}>
      <FlatList
        data={products}
        keyExtractor={(p) => String(p.id)}
        contentContainerStyle={{ padding: 14, paddingBottom: items.length ? 96 : 14 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.green} />}
        ListHeaderComponent={<Text style={s.h1}>Catálogo de exportación</Text>}
        renderItem={({ item: p }) => (
          <View style={s.card}>
            <Text style={s.emoji}>{p.image}</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{p.name} <Text style={s.muted}>· {p.variety}</Text></Text>
              <Text style={s.muted}>{p.origin} · {p.unit}</Text>
              <Text style={s.price}>{money(p.price)} <Text style={s.muted}>· stock {p.stock}</Text></Text>
            </View>
            <View style={s.qty}>
              <Pressable style={s.qtyBtn} onPress={() => add(p.id, -1)}><Text style={s.qtyBtnText}>−</Text></Pressable>
              <Text style={s.qtyNum}>{cart[p.id] ?? 0}</Text>
              <Pressable style={[s.qtyBtn, { backgroundColor: C.green }]} onPress={() => add(p.id, 1)}><Text style={[s.qtyBtnText, { color: '#fff' }]}>+</Text></Pressable>
            </View>
          </View>
        )}
      />
      {items.length > 0 && (
        <View style={s.cartBar}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.cream, fontSize: 12 }}>{items.reduce((t, i) => t + i.quantity, 0)} cajas</Text>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700' }}>{money(total)}</Text>
          </View>
          <Pressable style={[s.btn, { backgroundColor: C.terra, paddingHorizontal: 22 }]} onPress={checkout} disabled={sending}>
            {sending ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Confirmar pedido</Text>}
          </Pressable>
        </View>
      )}
    </View>
  );
}

const STATUS: Record<Order['status'], { color: string; label: string }> = {
  PENDIENTE: { color: '#B7791F', label: 'Pendiente' },
  PAGADO: { color: '#2B6CB0', label: 'Pagado' },
  CONFIRMADO: { color: C.ok, label: 'Confirmado' },
  RECHAZADO: { color: C.err, label: 'Rechazado' },
};

function Orders({ api }: { api: Api }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [notes, setNotes] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [o, n] = await Promise.all([api.orders(), api.notifications()]);
      setOrders(o); setNotes(n.slice(0, 3)); setError('');
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [api]);
  // Actualización periódica: los consumidores de eventos cambian el estado de forma asíncrona.
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);

  return (
    <ScrollView contentContainerStyle={{ padding: 14 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <Text style={s.h1}>Mis pedidos</Text>
      {!!error && <Text style={{ color: C.err, marginBottom: 8 }}>{error}</Text>}
      {!loading && orders.length === 0 && <Text style={s.muted}>Aún no tienes pedidos. Agrega productos en el catálogo.</Text>}
      {orders.map((o) => (
        <View key={o.id} style={[s.card, { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={s.cardTitle}>Pedido #{o.id}</Text>
            <View style={[s.badge, { backgroundColor: STATUS[o.status].color }]}><Text style={s.badgeText}>{STATUS[o.status].label}</Text></View>
          </View>
          <Text style={s.muted}>{o.items.map((i) => `${i.quantity}× ${i.name}`).join(' · ')}</Text>
          <Text style={s.price}>{money(o.total)}</Text>
          {!!o.reason && <Text style={{ color: C.err, marginTop: 2 }}>{o.reason}</Text>}
          <View style={s.timeline}>
            {o.timeline.map((t, i) => (
              <Text key={i} style={s.timelineItem}>● {t.event} <Text style={s.muted}>→ {t.status}</Text></Text>
            ))}
          </View>
        </View>
      ))}
      {notes.length > 0 && <Text style={[s.h1, { fontSize: 17, marginTop: 8 }]}>Notificaciones</Text>}
      {notes.map((n, i) => (
        <View key={i} style={[s.note, { borderLeftColor: n.kind === 'error' ? C.err : n.kind === 'success' ? C.ok : C.terra }]}>
          <Text style={{ fontWeight: '700', color: C.ink }}>{n.title}</Text>
          <Text style={s.muted}>{n.message}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

function Account({ api, session, server, onLogout, onChangeServer }: { api: Api; session: Session; server: string; onLogout: () => void; onChangeServer: () => void }) {
  const [me, setMe] = useState<Record<string, unknown> | null>(null);
  const [tls, setTls] = useState('');
  const info = jwtInfo(session.access);
  useEffect(() => {
    api.me().then(setMe).catch(() => {});
    health(server).then((h) => setTls(h.tls)).catch(() => {});
  }, [api, server]);

  const Row = ({ k, v }: { k: string; v: string }) => (
    <View style={s.row}><Text style={s.rowK}>{k}</Text><Text style={s.rowV}>{v}</Text></View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 14 }}>
      <Text style={s.h1}>Mi cuenta</Text>
      <View style={s.card}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{String(me?.name ?? session.username)}</Text>
          <Text style={s.muted}>{String(me?.email ?? '')}</Text>
        </View>
      </View>
      <Text style={[s.h1, { fontSize: 17 }]}>Seguridad de la sesión</Text>
      <View style={[s.card, { flexDirection: 'column', alignItems: 'stretch' }]}>
        <Row k="Proveedor de identidad" v="Keycloak (OIDC)" />
        <Row k="Cliente" v="agromarket-mobile" />
        <Row k="Firma del token" v={info.alg} />
        <Row k="Roles" v={info.roles.join(', ') || '—'} />
        <Row k="Token expira" v={new Date(info.exp * 1000).toLocaleTimeString()} />
        <Row k="Cifrado del canal" v={tls || '…'} />
        <Row k="Servidor" v={server.replace(/^https:\/\//, '')} />
      </View>
      <Pressable style={[s.btn, { backgroundColor: C.green, marginTop: 10 }]} onPress={onLogout}><Text style={s.btnText}>Cerrar sesión</Text></Pressable>
      <Pressable style={[s.btn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.green, marginTop: 10 }]} onPress={onChangeServer}>
        <Text style={[s.btnText, { color: C.green }]}>Cambiar servidor</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 26 },
  brand: { color: C.cream, fontSize: 38, fontWeight: '800', fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }) },
  brandSub: { color: '#C9D6CC', marginTop: 6, marginBottom: 30, fontSize: 14 },
  label: { color: C.cream, fontSize: 13, marginBottom: 6, marginTop: 12, fontWeight: '600' },
  inputDark: { backgroundColor: '#2A4A3A', color: '#fff', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  hintDark: { color: '#9FB3A6', fontSize: 12, marginTop: 10, lineHeight: 18 },
  btn: { borderRadius: 10, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  status: { marginTop: 16, fontSize: 13, lineHeight: 19 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 12, backgroundColor: C.green },
  headerTitle: { color: C.cream, fontSize: 22, fontWeight: '800', fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }) },
  headerUser: { color: C.cream, fontSize: 13 },
  h1: { fontSize: 21, fontWeight: '800', color: C.green, marginBottom: 12, marginTop: 4 },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 10, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.line },
  emoji: { fontSize: 34, marginRight: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  muted: { color: C.muted, fontSize: 13, fontWeight: '400' },
  price: { color: C.terra, fontWeight: '800', fontSize: 15, marginTop: 4 },
  qty: { flexDirection: 'row', alignItems: 'center', marginLeft: 8 },
  qtyBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' },
  qtyBtnText: { fontSize: 18, fontWeight: '700', color: C.green },
  qtyNum: { width: 26, textAlign: 'center', fontWeight: '700', color: C.ink },
  cartBar: { position: 'absolute', left: 12, right: 12, bottom: 12, backgroundColor: C.green, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center' },
  badge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  timeline: { marginTop: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6 },
  timelineItem: { fontSize: 12, color: C.green2, marginTop: 2 },
  note: { backgroundColor: '#fff', borderLeftWidth: 4, borderRadius: 8, padding: 10, marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.line },
  rowK: { color: C.muted, fontSize: 13 },
  rowV: { color: C.ink, fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 10 },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#fff' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabLabel: { fontSize: 12, color: C.muted, marginTop: 2 },
  toast: { position: 'absolute', top: 10, left: 14, right: 14, borderRadius: 12, padding: 12 },
  toastText: { color: '#fff', fontWeight: '600', textAlign: 'center' },
});
