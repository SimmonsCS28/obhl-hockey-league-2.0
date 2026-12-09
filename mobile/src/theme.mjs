// The website's colors, from frontend/src/styles/theme.css. tests/theme.test.mjs keeps them in step.
export const color = {
  bg: '#0b0c0f',
  elevated: '#0e1014',
  card: '#13171d',
  raised: '#161b22',
  accent: '#F6A91C',
  icy: '#9DB9CD',
  text: '#EAEEF2',
  secondary: '#B6C0C9',
  warning: '#E8C26A',
  border: 'rgba(157, 185, 205, 0.16)',
  headerBorder: 'rgba(246, 169, 28, 0.28)',
  // Phone only. A control outline needs more contrast than a card outline.
  outline: 'rgba(157, 185, 205, 0.45)',
};

// One family per weight. Pairing these with fontWeight makes Android draw a fake bold and lets iOS
// pick a different file, so the two phones stop matching.
export const font = {
  body: 'Saira_400Regular',
  strong: 'Saira_700Bold',
  label: 'SairaCondensed_700Bold',
  display: 'SairaCondensed_900Black',
};
