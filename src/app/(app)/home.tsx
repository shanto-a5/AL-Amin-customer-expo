import { router } from 'expo-router';
import * as React from 'react';
import {
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { vantaApi } from '@/api/vanta-api';
import {
  AppHeader,
  OfferRow,
  OperatorTile,
  WalletBalanceCard,
} from '@/components/fintech-ui';
import {
  LoadingSkeleton,
  Screen,
  SectionHeader,
  StatusIndicator,
} from '@/components/ui';
import type { OfferDto } from '@/domain/types';
import { useFocusRefresh } from '@/modules/navigation/focus-refresh';
import { withSession, type ProtectedRoute } from '@/modules/session/route-guard';
import type { SessionContextValue } from '@/modules/session/session-context';
import { notificationService } from '@/services/notification-service';
import {
  baseFontFamily,
  colors,
  formatBdt,
  OPERATORS,
  OPERATOR_LIST,
  OPERATOR_LOGOS,
  radius,
  type,
  type OperatorCode,
  type OperatorMeta,
} from '@/theme/tokens';
import { formatCountdown } from '@/utils/countdown';



function selectPopularOffers(all: OfferDto[]): OfferDto[] {
  if (all.length <= 3) return all;
  const picked: OfferDto[] = [];
  const seenOperators = new Set<string>();

  for (const offer of all) {
    if (!seenOperators.has(offer.operator)) {
      picked.push(offer);
      seenOperators.add(offer.operator);
      if (picked.length === 3) return picked;
    }
  }
  for (const offer of all) {
    if (!picked.some((p) => p.id === offer.id)) {
      picked.push(offer);
      if (picked.length === 3) break;
    }
  }
  return picked;
}

function CustomerHomeScreen({ session }: { session: SessionContextValue }): React.JSX.Element {
  useFocusRefresh();
  const user = session.user;
  const unread = user ? notificationService.unreadCount(user.id) : 0;

  const [balanceVisible, setBalanceVisible] = React.useState(true);
  const [popularOffers, setPopularOffers] = React.useState<OfferDto[]>([]);
  const [operatorList, setOperatorList] = React.useState<OperatorMeta[]>(OPERATOR_LIST);
  const [loadingOffers, setLoadingOffers] = React.useState(true);

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [refreshing, setRefreshing] = React.useState(false);

  const loadOffers = React.useCallback(async () => {
    try {
      const res = await vantaApi.offers();
      setPopularOffers(selectPopularOffers(res.offers));
    } catch {
      // Keep existing offers if offline
    } finally {
      setLoadingOffers(false);
    }
  }, []);

  const loadOperators = React.useCallback(async () => {
    try {
      const res = await vantaApi.operators();
      if (res.operators && res.operators.length > 0) {
        const activeOps = res.operators.filter((o) => o.isActive);
        if (activeOps.length > 0) {
          const mapped: OperatorMeta[] = activeOps.map((op) => {
            const builtin = OPERATORS[op.code as OperatorCode];
            return {
              code: op.code,
              name: op.name,
              bnName: builtin?.bnName || op.name,
              shortLabel: op.code,
              symbolLabel: op.code.slice(0, 2),
              color: op.brandColor || builtin?.color || '#00C8FF',
              softBg: `${op.brandColor || builtin?.color || '#00C8FF'}22`,
              prefixes: op.prefixes || builtin?.prefixes || [],
              tagline: op.region ? `${op.region} Network` : (builtin?.tagline || `${op.code} network`),
              logo: op.logoUrl ? { uri: op.logoUrl } : (builtin?.logo || OPERATOR_LOGOS.GP),
            };
          });
          setOperatorList(mapped);
        }
      }
    } catch {
      // Keep existing operators if offline
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    Promise.all([vantaApi.offers().catch(() => null), vantaApi.operators().catch(() => null)]).then(([offRes, opRes]) => {
      if (!mounted) return;
      if (offRes?.offers) setPopularOffers(selectPopularOffers(offRes.offers));
      if (opRes?.operators && opRes.operators.length > 0) {
        const activeOps = opRes.operators.filter((o) => o.isActive);
        if (activeOps.length > 0) {
          const mapped: OperatorMeta[] = activeOps.map((op) => {
            const builtin = OPERATORS[op.code as OperatorCode];
            return {
              code: op.code,
              name: op.name,
              bnName: builtin?.bnName || op.name,
              shortLabel: op.code,
              symbolLabel: op.code.slice(0, 2),
              color: op.brandColor || builtin?.color || '#00C8FF',
              softBg: `${op.brandColor || builtin?.color || '#00C8FF'}22`,
              prefixes: op.prefixes || builtin?.prefixes || [],
              tagline: op.region ? `${op.region} Network` : (builtin?.tagline || `${op.code} network`),
              logo: op.logoUrl ? { uri: op.logoUrl } : (builtin?.logo || OPERATOR_LOGOS.GP),
            };
          });
          setOperatorList(mapped);
        }
      }
      setLoadingOffers(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const pendingAddMoney = React.useMemo(
    () => user?.pendingAddMoney ?? [],
    [user?.pendingAddMoney],
  );

  React.useEffect(() => {
    if (pendingAddMoney.length === 0) return;
    let pollCount = 0;
    const interval = setInterval(() => {
      setNowMs(Date.now());
      pollCount += 1;
      if (pollCount % 4 === 0) {
        void session.refresh();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [pendingAddMoney.length, session]);

  const onPullRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([session.refresh(), loadOffers(), loadOperators()]);
    } finally {
      setRefreshing(false);
    }
  }, [session, loadOffers, loadOperators]);

  const navigateToOperator = (code: string) => {
    router.push({ pathname: '/operator/[operatorCode]', params: { operatorCode: code } });
  };

  const pairedOperators = React.useMemo(() => {
    const pairs: [OperatorMeta, OperatorMeta | null][] = [];
    for (let i = 0; i < operatorList.length; i += 2) {
      pairs.push([operatorList[i], operatorList[i + 1] || null]);
    }
    return pairs;
  }, [operatorList]);

  return (
    <Screen
      padded
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onPullRefresh}
          tintColor={colors.primary}
        />
      }
    >
      {/* Compact Brand Header */}
      <AppHeader
        unreadCount={unread}
        onPressNotifications={() => router.push('/notifications')}
      />

      {/* Welcome Area */}
      <View style={styles.welcome}>
        <Text style={type.eyebrow}>Your everyday mobile wallet</Text>
        <Text style={styles.welcomeTitle}>Welcome back</Text>
        <Text style={styles.welcomeSubtitle}>
          Manage your wallet and recharge in a few taps.
        </Text>
      </View>

      {/* Wallet Balance Card */}
      <WalletBalanceCard
        balance={user?.balance ?? 0}
        visible={balanceVisible}
        onToggleVisibility={() => setBalanceVisible((prev) => !prev)}
        customerId={user?.customerId || 'AP-100001'}
        onAddMoney={() => router.push('/add-money')}
      />

      {/* Active Processing Add Money Hold(s) */}
      {pendingAddMoney.map((trx) => {
        const countdown = formatCountdown(trx.expiresAt || trx.scheduledReleaseAt, nowMs);
        return (
          <View key={trx.trxId} style={styles.pendingCard}>
            <View style={styles.pendingTopRow}>
              <StatusIndicator status="PROCESSING" label="Verification in progress" />
              <View style={styles.countdownPill}>
                <Text style={styles.countdownText}>{countdown}</Text>
              </View>
            </View>
            <Text style={styles.pendingBody}>
              {trx.paymentGateway} · {formatBdt(trx.amount)} verification window (অ্যাড মানি যাচাই করা হচ্ছে). Admin will credit your balance shortly.
            </Text>
            <View style={styles.pendingFooter}>
              <Text style={styles.pendingRef}>Ref: {trx.trxId}</Text>
            </View>
          </View>
        );
      })}

      {/* Operator Selection */}
      <View style={styles.section}>
        <SectionHeader
          title="Choose your operator"
          caption="অপারেটর নির্বাচন করে রিচার্জ বা অফার দেখুন"
          actionLabel="View all"
          onAction={() => router.push('/offers')}
        />

        <View style={styles.operatorGrid}>
          {pairedOperators.map(([leftOp, rightOp], idx) => (
            <View key={idx} style={styles.operatorPairRow}>
              <OperatorTile
                operator={leftOp}
                onPress={() => navigateToOperator(leftOp.code)}
                style={styles.operatorHalf}
              />
              {rightOp ? (
                <OperatorTile
                  operator={rightOp}
                  onPress={() => navigateToOperator(rightOp.code)}
                  style={styles.operatorHalf}
                />
              ) : (
                <View style={[styles.operatorHalf, { opacity: 0 }]} />
              )}
            </View>
          ))}
        </View>
      </View>

      {/* Popular Offers */}
      <View style={styles.section}>
        <SectionHeader
          title="Popular offers"
          caption="Hand-picked bundles from your operators"
          actionLabel="See all offers"
          onAction={() => router.push('/offers')}
        />

        {loadingOffers ? (
          <LoadingSkeleton rows={2} height={86} />
        ) : (
          <View style={styles.offersList}>
            {popularOffers.map((offer) => (
              <OfferRow
                key={offer.id}
                offer={offer}
                actionLabel="View offer →"
                onPress={() =>
                  router.push({
                    pathname: '/operator/[operatorCode]',
                    params: { operatorCode: offer.operator, offerId: offer.id },
                  })
                }
              />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  welcome: {
    marginBottom: 18,
  },
  welcomeTitle: {
    fontFamily: baseFontFamily,
    marginTop: 6,
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: colors.text,
  },
  welcomeSubtitle: {
    fontFamily: baseFontFamily,
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },

  pendingCard: {
    marginTop: 12,
    padding: 15,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 84, 0.28)',
    gap: 8,
  },
  pendingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  countdownPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.xs,
    backgroundColor: colors.warningSoft,
  },
  countdownText: {
    fontFamily: baseFontFamily,
    fontSize: 12,
    fontWeight: '700',
    color: colors.warning,
  },
  pendingBody: {
    fontFamily: baseFontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textMuted,
  },
  pendingFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  pendingRef: {
    fontFamily: baseFontFamily,
    fontSize: 11,
    color: colors.textFaint,
  },
  settleAction: {
    paddingVertical: 2,
  },
  settleActionText: {
    fontFamily: baseFontFamily,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },

  section: {
    marginTop: 28,
  },
  operatorGrid: {
    gap: 10,
  },
  operatorPairRow: {
    flexDirection: 'row',
    gap: 10,
  },
  operatorHalf: {
    flex: 1,
  },
  offersList: {
    gap: 10,
  },
});

export default withSession(CustomerHomeScreen, '/home' satisfies ProtectedRoute);
