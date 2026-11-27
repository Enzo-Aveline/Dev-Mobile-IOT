import Svg, { Defs, LinearGradient, Stop, Path, Ellipse, Rect, Circle, G, Line } from 'react-native-svg';
export function RoomScene({ large, small, live }: { large: boolean; small: boolean; live: boolean }) {
  return <Svg width="100%" height="190" viewBox="0 0 300 210" accessibilityLabel="Illustration de la pièce et de ses deux lampes">
    <Defs><LinearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#E1E9DF"/><Stop offset="1" stopColor="#B8CDBD"/></LinearGradient><LinearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#E7DDC8"/><Stop offset="1" stopColor="#CEC1A8"/></LinearGradient></Defs>
    <Ellipse cx="150" cy="179" rx="120" ry="22" fill="#1B3029" opacity=".09"/>
    <Path d="m31 133 122-63 121 62-122 66Z" fill="url(#floor)"/>
    <Path d="M31 133V42l122-26v54Z" fill="url(#wall)"/>
    <Path d="M153 16 274 62v70L153 70Z" fill="#D8E2D3"/>
    <Path d="M153 16v54" stroke="#A7BCA7"/>
    <Path d="m45 47 58-12v49l-58 20Z" fill="#FBF8E7" stroke="#BACAB9" strokeWidth="4"/>
    <Path d="M74 42v54M46 73l57-17" stroke="#C3D3BF" strokeWidth="2"/>
    <Path d="m183 47 37 14v28l-37-14Z" fill="#A1B5A0"/><Path d="m188 72 9-13 6 10 9-4 4 15Z" fill="#CFDDC5"/>
    <Path d="m96 146 61-33 66 32-61 36Z" fill="#EFF0E3" opacity=".85"/><Path d="m103 147 55-29 55 27-53 29Z" fill="none" stroke="#D9DDC7"/>
    <G><Path d="m70 123 65-32 29 13v33l-61 34-33-18Z" fill="#637E6A"/>
    <Path d="m71 104 62-28 23 11v31l-62 33-23-13Z" fill="#758E75"/>
    <Path d="m81 117 53-25 17 9-52 27Z" fill="#A1B297"/><Path d="m99 128 52-27v17l-52 29Z" fill="#8EA587"/>
    <Path d="m66 116 14-7 18 9v31l-13 8-19-11Z" fill="#8FA486"/>
    <Path d="m142 93 12-6 20 9v31l-14 8-18-10Z" fill="#8FA486"/>
    <Line x1="90" y1="154" x2="90" y2="162" stroke="#364D3C" strokeWidth="3"/><Line x1="161" y1="133" x2="161" y2="141" stroke="#364D3C" strokeWidth="3"/></G>
    <Ellipse cx="175" cy="146" rx="24" ry="12" fill="#B89F7D"/><Path d="M151 142v5a24 12 0 0 0 48 0v-5" fill="#BBA382"/><Ellipse cx="175" cy="141" rx="24" ry="12" fill="#D1B994"/><Rect x="174" y="134" width="8" height="5" rx="1" fill="#EEE8D6"/>
    <G><Ellipse cx="236" cy="132" rx="13" ry="6" fill="#698B64"/><Path d="m227 127 3 15q6 5 12 0l3-15Z" fill="#BC9974"/><Path d="M236 129V95m0 18c-17-1-18-15-11-18 9 0 11 10 11 18Zm0-6c15-2 18-14 12-18-8 0-13 11-12 18Z" stroke="#567A54" strokeWidth="2" fill="#6B8D5C"/></G>
    <G><Ellipse cx="56" cy="131" rx="11" ry="4" fill="#40564D"/><Line x1="56" y1="128" x2="56" y2="88" stroke="#40564D" strokeWidth="3"/>
    {large && live && <Ellipse cx="56" cy="120" rx="26" ry="16" fill="#F5D67B" opacity=".4"/>}
    <Path d="m45 69-7 20q17 10 35 0l-7-20Z" fill={large && live ? '#F8D987' : '#EEE9D3'} stroke="#D4CEB2"/><Ellipse cx="55.5" cy="69" rx="10.5" ry="4" fill="#F6EFDC"/></G>
    <G><Ellipse cx="203" cy="111" rx="13" ry="6" fill="#9F8E73"/><Path d="M191 109v12l12 6 12-7v-11" fill="#A6967E"/><Ellipse cx="203" cy="108" rx="14" ry="6" fill="#C4B49A"/>
    {small && live && <Circle cx="203" cy="95" r="22" fill="#F5D67B" opacity=".35"/>}
    <Line x1="203" y1="106" x2="203" y2="92" stroke="#6C7564" strokeWidth="2"/><Path d="m196 81-4 12q11 6 22 0l-4-12Z" fill={small && live ? '#F8D987' : '#E5DFC7'}/></G>
    <Path d="m31 133 121 65 122-66" fill="none" stroke="#BFB499" strokeWidth="2"/>
  </Svg>;
}
