import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
export type Ambience = 'day' | 'night' | 'stale';
// The hero takes the light of the real room. "stale" is grey: the app does not know the current state.
export const ambiences = {
  day: { bg: '#C9E0E3', text: '#12363B', soft: '#31555A', floor: '#A5C6CA', sky: '#F4FBFB', frame: '#FFFFFF', sofa: '#1F6F78', sofaDark: '#175860', wood: '#8B6B4C', shade: '#FFFFFF', metal: '#4D6C70', person: '#12363B' },
  night: { bg: '#12363B', text: '#FFFFFF', soft: '#C6D9DB', floor: '#0B272B', sky: '#071B1E', frame: '#3D6268', sofa: '#2F747C', sofaDark: '#235C63', wood: '#6C5440', shade: '#6F8C90', metal: '#6F8C90', person: '#A9C6C9' },
  stale: { bg: '#D6DEDE', text: '#12363B', soft: '#43575A', floor: '#C2CDCD', sky: '#E6ECEC', frame: '#EEF2F2', sofa: '#9CADAF', sofaDark: '#8B9D9F', wood: '#A3A9A8', shade: '#E6ECEC', metal: '#92A3A5', person: '#798C8E' },
};
export function RoomScene({ ambience, large, small, heating, occupied }: { ambience: Ambience; large: boolean; small: boolean; heating: boolean; occupied: boolean }) {
  const c = ambiences[ambience], glow = ambience === 'night' ? .34 : .5;
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: '100%', aspectRatio: 350 / 160 }}><Svg width="100%" height="100%" viewBox="0 0 350 160">
    <Rect x="-200" y="132" width="750" height="40" fill={c.floor}/>
    <G><Rect x="92" y="8" width="92" height="78" rx="4" fill={c.frame}/><Rect x="98" y="14" width="80" height="66" rx="2" fill={c.sky}/>
      {ambience === 'day' && <Circle cx="157" cy="33" r="9" fill="#F7C65B"/>}
      {ambience === 'night' && <Path d="M162 38a11 11 0 0 1-13-14 11 11 0 1 0 13 14Z" fill="#DCE9E9"/>}
      <Path d="M138 14v66M98 48h80" stroke={c.frame} strokeWidth="4"/></G>
    <G>{[0,1,2,3,4,5].map(i => <Rect key={i} x={103 + i * 12} y="98" width="9" height="32" rx="3" fill={heating ? '#E4693F' : c.shade}/>)}<Path d="M100 104h74M100 123h74" stroke={heating ? '#B8451F' : c.metal} strokeWidth="2.5"/></G>
    {large && <><Path d="M32 47 2 132h86L58 47Z" fill="#F7C65B" opacity={glow}/><Ellipse cx="45" cy="136" rx="44" ry="7" fill="#F7C65B" opacity={glow}/><Path d="M37 23 26-6h38L53 23Z" fill="#F7C65B" opacity={glow * .7}/></>}
    <G><Path d="M45 47v88" stroke={c.metal} strokeWidth="3.5"/><Ellipse cx="45" cy="136" rx="15" ry="3.5" fill={c.metal}/><Path d="m35 22-9 26h38l-9-26Z" fill={large ? '#FFE3A0' : c.shade}/></G>
    <G><Rect x="199" y="74" width="92" height="46" rx="12" fill={c.sofaDark}/>
      {occupied && <><Circle cx="245" cy="61" r="10" fill={c.person}/><Path d="M227 108V90a18 18 0 0 1 36 0v18Z" fill={c.person}/></>}
      <Rect x="199" y="102" width="92" height="31" rx="7" fill={c.sofa}/><Rect x="190" y="90" width="18" height="40" rx="8" fill={c.sofa}/><Rect x="282" y="90" width="18" height="40" rx="8" fill={c.sofa}/><Path d="M200 130v7m90-7v7" stroke={c.metal} strokeWidth="4"/></G>
    {small && <><Circle cx="325" cy="84" r="40" fill="#F7C65B" opacity={glow * .45}/><Circle cx="325" cy="84" r="25" fill="#F7C65B" opacity={glow * .7}/></>}
    <G><Path d="M325 88v14" stroke={c.metal} strokeWidth="3.5"/><Path d="m318 70-7 19h28l-7-19Z" fill={small ? '#FFE3A0' : c.shade}/><Rect x="307" y="102" width="36" height="6" rx="2" fill={c.wood}/><Path d="M311 108v28m28-28v28" stroke={c.wood} strokeWidth="4"/></G>
  </Svg></View>;
}
