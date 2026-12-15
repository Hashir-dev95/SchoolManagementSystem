import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useAuth} from '../../context/AuthContext';
import {hasPermission, PERMISSIONS} from '../../constants/permissions';
import {adminService, type PrincipalDirectoryItem} from '../../services/admin/adminService';
import {Button, ScreenHeading, SectionCard} from '../../components/hiraDashboard';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {colors, typography} from '../../theme/hiraDashboard';

type BranchOption = { _id: string; name: string; code: string };
type StatusFilter = 'all' | 'active' | 'inactive';

export default function PrincipalDirectoryScreen({navigation}: {navigation: {navigate: (route: 'CreatePrincipal') => void}}) {
  const {accessToken, user} = useAuth();
  const allowed = user?.role === 'super_admin' && hasPermission(user.role, PERMISSIONS.PRINCIPALS_MANAGE);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchId, setBranchId] = useState('');
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [rows, setRows] = useState<PrincipalDirectoryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [loadedQuery, setLoadedQuery] = useState('');
  const generation = useRef(0);
  const branchGeneration = useRef(0);
  const authorityKey = JSON.stringify([accessToken, user?.id, user?.role]);
  const queryKey = JSON.stringify([authorityKey, branchId, debouncedSearch, status]);

  const loadBranches = useCallback(async () => {
    if (!accessToken || !allowed) return;
    const request = ++branchGeneration.current;
    try {
      const response = await adminService.getBranches(accessToken);
      const available = Array.isArray(response.branches) ? response.branches : [];
      if (request !== branchGeneration.current) return;
      setBranches(available);
      setBranchId(current => available.some(branch => branch._id === current) ? current : '');
    } catch (requestError) {
      if (request === branchGeneration.current)
        setError(requestError instanceof Error ? requestError.message : 'Unable to load branches.');
    }
  }, [accessToken, allowed]);

  useFocusEffect(useCallback(() => {
    loadBranches().catch(() => undefined);
    return () => { generation.current += 1; branchGeneration.current += 1; };
  }, [loadBranches]));

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (beforeId?: string) => {
    const request = ++generation.current;
    if (!accessToken || !allowed || !branchId) {
      setRows([]);
      setCursor(null);
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    if (beforeId) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const response = await adminService.getPrincipals(accessToken, {
        branchId,
        search: debouncedSearch || undefined,
        status,
        beforeId,
      });
      if (request !== generation.current) return;
      setRows(current => beforeId ? [...current, ...response.data.principals] : response.data.principals);
      setCursor(response.data.nextBeforeId);
      setLoadedQuery(queryKey);
    } catch (requestError) {
      if (request === generation.current) {
        setError(requestError instanceof Error ? requestError.message : 'Unable to load Principals.');
        if (!beforeId) setRows([]);
      }
    } finally {
      if (request === generation.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [accessToken, allowed, branchId, debouncedSearch, status, queryKey]);

  useEffect(() => {
    load().catch(() => undefined);
    return () => { generation.current += 1; };
  }, [load]);

  const selectedBranch = branches.find(branch => branch._id === branchId);
  if (!allowed) return <View style={styles.center}><LocalizedText>Principal directory is unavailable for this account.</LocalizedText></View>;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeading title="Principal directory" subtitle="Find Principal accounts within one selected branch." />
        <SectionCard title="Branch scope">
          <Pressable accessibilityRole="button" accessibilityLabel="Select branch" onPress={() => setBranchPickerOpen(value => !value)} style={styles.selector}>
            <Text style={styles.selectorLabel}>{selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'Choose a branch'}</Text>
            <Text style={styles.chevron}>⌄</Text>
          </Pressable>
          {!branchId || branchPickerOpen ? (
            <View style={styles.branchOptions}>
              {branches.map(branch => <Pressable key={branch._id} accessibilityRole="button" accessibilityLabel={`Branch ${branch.name}`} onPress={() => {setBranchId(branch._id);setBranchPickerOpen(false);}} style={styles.branchOption}><Text style={styles.name}>{branch.name}</Text><Text style={styles.email}>{branch.code}</Text></Pressable>)}
              {branches.length === 0 ? <Text style={styles.message}>No branches are available.</Text> : null}
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="Search Principals"
            placeholder="Search name or email"
            placeholderTextColor={colors.muted}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
            editable={Boolean(branchId)}
            style={[styles.search, !branchId && styles.disabled]}
          />
          <View style={styles.filters}>
            {(['all', 'active', 'inactive'] as const).map(value => (
              <Pressable key={value} accessibilityRole="button" accessibilityState={{selected: status === value}} onPress={() => setStatus(value)} style={[styles.filter, status === value && styles.filterSelected]}>
                <Text style={[styles.filterText, status === value && styles.filterTextSelected]}>{value[0].toUpperCase() + value.slice(1)}</Text>
              </Pressable>
            ))}
          </View>
        </SectionCard>

        <SectionCard title="Principals">
          {!branchId ? <Text style={styles.message}>Choose a branch to view its Principal accounts.</Text> : null}
          {loading ? <ActivityIndicator accessibilityLabel="Loading Principals" color={colors.primary} /> : null}
          {error ? <View><Text style={styles.error}>{error}</Text><Button title="Retry" variant="secondary" onPress={() => load().catch(() => undefined)} /></View> : null}
          {!loading && !error && branchId && rows.length === 0 ? <Text style={styles.message}>No Principals match this branch and search.</Text> : null}
          {(loadedQuery === queryKey ? rows : []).map(row => (
            <View key={row.id} style={styles.row}>
              <View style={styles.rowCopy}>
                <Text style={styles.name}>{row.fullName}</Text>
                <Text style={styles.email}>{row.email}</Text>
              </View>
              <Text style={[styles.badge, row.isActive ? styles.active : styles.inactive]}>{row.isActive ? 'Active' : 'Inactive'}</Text>
            </View>
          ))}
          {cursor && !loading ? <Button title={loadingMore ? 'Loading…' : 'Load more'} variant="secondary" disabled={loadingMore} onPress={() => load(cursor).catch(() => undefined)} /> : null}
          {branchId ? <Button title="Create Principal" variant="primary" onPress={() => navigation.navigate('CreatePrincipal')} /> : null}
        </SectionCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: colors.background},
  content: {padding: 18, gap: 10},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24},
  selector: {minHeight: 48, paddingHorizontal: 13, borderRadius: 11, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  selectorLabel: {...typography.body, color: colors.ink},
  chevron: {...typography.h2, color: colors.muted},
  search: {minHeight: 46, borderWidth: 1, borderColor: colors.border, borderRadius: 11, marginTop: 12, paddingHorizontal: 12, color: colors.ink, ...typography.body},
  disabled: {opacity: 0.5},
  filters: {flexDirection: 'row', gap: 8, marginTop: 10},
  filter: {paddingHorizontal: 12, minHeight: 38, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card},
  filterSelected: {backgroundColor: colors.soft, borderColor: colors.primary},
  filterText: {...typography.caption, color: colors.muted},
  filterTextSelected: {color: colors.primary},
  row: {minHeight: 66, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 10},
  rowCopy: {flex: 1},
  name: {...typography.bodyStrong, color: colors.ink},
  email: {...typography.caption, color: colors.muted, marginTop: 3},
  badge: {...typography.caption, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, overflow: 'hidden'},
  active: {color: '#246443', backgroundColor: '#e2f4e9'},
  inactive: {color: '#8b4c26', backgroundColor: '#fff0df'},
  message: {...typography.small, color: colors.muted, paddingVertical: 8},
  error: {...typography.small, color: colors.danger.text, paddingVertical: 8},
  branchOptions: {maxHeight: 220, marginTop: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10},
  branchOption: {minHeight: 54, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border},
});
