import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import Animated, { cubicBezier } from 'react-native-reanimated';
import back from '@assets/bag/back.png';
import bread from '@assets/bag/bread.png';
import carrots from '@assets/bag/carrots.png';
import front from '@assets/bag/front.png';
import greens from '@assets/bag/greens.png';
import head from '@assets/bag/head.png';
import milk from '@assets/bag/milk.png';
import { Press } from '@/components/press';
import { Txt } from '@/components/txt';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { colors } from '@/theme';

const ITEMS = [
  { id: 'bread', name: 'Baguette', amount: '1 loaf' },
  { id: 'carrots', name: 'Carrots', amount: '6 pcs' },
  { id: 'greens', name: 'Leafy greens', amount: '1 bunch' },
  { id: 'milk', name: 'Fresh milk', amount: '2 L' },
];
const HEARTS = [-60, -40, -20, 0, 20, 40, 60];

type Props = {
  /** Degrees the dog leans, for the field being typed in. */
  tilt?: number;
  /** Smaller, without the list, for sign-up and password reset. */
  compact?: boolean;
};

/** The dog in the grocery bag from the login page. Ticking an item drops it into the bag. */
export function GroceryBag({ tilt = 0, compact = false }: Props) {
  const window = useWindowDimensions();
  const reduced = useReducedMotion();
  const [inBag, setInBag] = useState(['bread', 'carrots']);
  const [pets, setPets] = useState(0);
  const width = compact ? 200 : Math.min(window.width - 32, Math.max(290, window.height * 0.42));
  const height = width * 0.8;

  const layer = (source: ImageSourcePropType) => <Image source={source} style={{ width, height }} fadeDuration={0} />;
  const item = (id: string, source: ImageSourcePropType) => (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          transform: [{ translateY: inBag.includes(id) ? 0 : height * 0.6 }],
          transitionProperty: 'transform',
          transitionDuration: reduced ? 0 : 280,
          transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
        },
      ]}
    >
      {layer(source)}
    </Animated.View>
  );

  return (
    <View style={{ width }}>
      <View style={{ width, height, overflow: 'hidden' }}>
        <View style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
          <View style={StyleSheet.absoluteFill}>{layer(back)}</View>
          {item('bread', bread)}
          {item('milk', milk)}
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                transformOrigin: '50% 82%',
                transform: [{ rotate: reduced ? '0deg' : `${tilt}deg` }],
                transitionProperty: 'transform',
                transitionDuration: reduced ? 0 : 280,
                transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
              },
            ]}
          >
            {layer(head)}
          </Animated.View>
          {item('greens', greens)}
          {item('carrots', carrots)}
          <View style={StyleSheet.absoluteFill}>{layer(front)}</View>
        </View>
        <Pressable
          onPress={() => setPets(pets + 1)}
          accessibilityRole="button"
          accessibilityLabel="Pet the dog"
          style={{ position: 'absolute', left: width * 0.2, top: height * 0.1, width: width * 0.6, height: height * 0.65 }}
        />
        {pets > 0 && !reduced && HEARTS.map((x, i) => (
          <Animated.Text
            key={`${pets}-${i}`}
            importantForAccessibility="no"
            pointerEvents="none"
            style={[
              styles.heart,
              {
                left: width / 2 - 13 + x, top: height * 0.45,
                animationName: {
                  from: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
                  to: { opacity: 0, transform: [{ translateY: -height * 0.4 }, { scale: 1.5 }] },
                },
                animationDuration: 1300,
                animationDelay: ((i * 3) % 7) * 70,
                animationFillMode: 'both',
                animationTimingFunction: 'ease-out',
              },
            ]}
          >
            ♥
          </Animated.Text>
        ))}
      </View>
      <View style={[styles.front, compact && styles.frontCompact]}>
        <View style={[styles.fold, { width: width * 0.08 }]} />
        {!compact && (
          <View style={styles.list}>
            <View style={styles.header}>
              <Txt weight="black" accessibilityRole="header">Grocery list</Txt>
              <Txt weight="bold" size={14} color={colors.mute}>{`${inBag.length} of ${ITEMS.length} in the bag`}</Txt>
            </View>
            {ITEMS.map(({ id, name, amount }) => {
              const on = inBag.includes(id);
              return (
                <Press
                  key={id}
                  onPress={() => setInBag(on ? inBag.filter((x) => x !== id) : [...inBag, id])}
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${name}, ${amount}`}
                  accessibilityState={{ checked: on }}
                  style={styles.row}
                >
                  <View style={[styles.box, on && styles.boxOn]}>
                    {on && <MaterialCommunityIcons name="check-bold" size={14} color={colors.white} />}
                  </View>
                  <Txt weight="bold" size={15} color={on ? colors.mute : colors.ink} style={[styles.name, on && styles.done]}>{name}</Txt>
                  <Txt size={15} color={colors.mute}>{amount}</Txt>
                </Press>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heart: { position: 'absolute', fontSize: 26, color: colors.heart },
  front: {
    marginTop: -1, paddingTop: 4, paddingBottom: 16, paddingLeft: '7%', paddingRight: '11%', overflow: 'hidden',
    backgroundColor: colors.kraft, borderBottomLeftRadius: 8, borderBottomRightRadius: 8,
  },
  frontCompact: { height: 24 },
  fold: { position: 'absolute', right: 0, top: 0, bottom: 0, backgroundColor: colors.kraftDark },
  list: { backgroundColor: colors.paper, borderRadius: 4, paddingHorizontal: 6 },
  header: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 8,
    paddingVertical: 7, paddingHorizontal: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 8, borderTopWidth: 1, borderColor: colors.line },
  box: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: colors.outline,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.leaf, borderColor: colors.leaf },
  name: { flex: 1 },
  done: { textDecorationLine: 'line-through' },
});
