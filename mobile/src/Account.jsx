import React, { useContext, useState } from 'react';
import { KeyboardAvoidingView, Linking, ScrollView, Text, TextInput, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { assignedLeagueCodes } from '../../frontend/src/utils/leagueSelection';
import { LeagueContext } from './state';
import { color } from './theme.mjs';
import { base } from './session';
import { request } from './hockey.mjs';
import { adminUrl, privacyUrl } from './member.mjs';
import { Button, Picker, s, usePageStyle } from './ui';

function Field({ label, secret = false, ...props }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.body}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={s.field}
        selectionColor={color.accent}
        cursorColor={color.accent}
        secureTextEntry={secret}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
      />
    </View>
  );
}
const openWebsite = (url) =>
  Linking.openURL(url).catch(() => {
    throw new Error('Unable to open the website.');
  });
export function Account({ navigation }) {
  const { session, member, login, logout, prefer, warning, refresh } = useContext(LeagueContext);
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [pending, setPending] = useState(null);
  const [next, setNext] = useState(''),
    [confirm, setConfirm] = useState(''),
    [question, setQuestion] = useState(''),
    [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  }
  async function tryDemo(scoring) {
    await login({ id: scoring ? 101 : 100, preferred: scoring ? 'D' : 'C' });
    navigation.popTo('League', { screen: 'My OBHL' });
  }
  async function signIn() {
    let result = pending;
    if (!result) {
      try {
        result = await request(base, '/auth/login', {
          method: 'POST',
          body: { usernameOrEmail: username.trim(), password },
        });
      } catch (e) {
        throw new Error(
          e.status === 429
            ? 'Too many tries. Wait 15 minutes, then try again.'
            : e.status
              ? 'Check your sign-in details and try again.'
              : 'Unable to reach OBHL. Check your connection.',
        );
      }
      if (result.mustChangePassword) {
        setPending(result);
        return;
      }
    } else {
      if (next.length < 8 || next !== confirm)
        throw new Error('Enter matching passwords of at least eight characters.');
      if (!result.hasSecurityQuestion && (!question.trim() || !answer.trim()))
        throw new Error('Enter a recovery question and answer.');
      await request(base, '/auth/change-password', {
        method: 'POST',
        token: result.token,
        body: {
          oldPassword: password,
          newPassword: next,
          ...(!result.hasSecurityQuestion && {
            securityQuestion: question.trim(),
            securityAnswer: answer.trim(),
          }),
        },
      });
    }
    await login({ id: result.user.id, token: result.token });
    navigation.popTo('League', { screen: 'My OBHL' });
  }
  const codes = assignedLeagueCodes(member?.memberships || []);
  const admin = adminUrl(base, member);
  const headerHeight = useHeaderHeight();
  const page = usePageStyle();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={page}>
        {!!warning && <Text style={s.detail}>{warning}</Text>}
        {session ? (
          <>
            <Text style={s.title}>{member?.username || 'My account'}</Text>
            {member ? (
              <>
                {admin && (
                  <View style={s.card}>
                    <Text style={s.heading}>Admin tools</Text>
                    <Text style={s.detail}>
                      Opens the OBHL website in your browser. Sign in there the first time.
                    </Text>
                    <Button
                      title="Open admin tools"
                      onPress={() => run(() => openWebsite(admin))}
                    />
                  </View>
                )}
                <Picker
                  label="Preferred league"
                  value={member.preferred || 'Automatic'}
                  items={[
                    { id: 'auto', name: 'Automatic' },
                    ...codes.map((code) => ({ id: code, name: code })),
                  ]}
                  choose={(item) => run(() => prefer(item.id === 'auto' ? null : item.id))}
                />
                <Text style={s.detail}>
                  Sets the league you see first on Home, Games and Standings.
                </Text>
                {member.memberships.map((m) => (
                  <View key={m.seasonId} style={s.card}>
                    <Text style={s.label}>{m.leagueCode} League</Text>
                    <Text style={s.body}>{m.sessionName}</Text>
                    <Text style={s.detail}>{m.roles.join(' · ') || 'Member'}</Text>
                  </View>
                ))}
              </>
            ) : (
              <Button title="Refresh account" onPress={refresh} />
            )}
            <Button
              title="Sign out"
              secondary
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await logout();
                  navigation.goBack();
                })
              }
            />
          </>
        ) : (
          <>
            <Text style={s.title}>{pending ? 'Set your password' : 'My OBHL'}</Text>
            {!base ? (
              <>
                <Text style={s.detail}>Choose a fictional account. Sign out anytime to switch.</Text>
                <View style={s.card}>
                  <Text style={s.heading}>Alex Morgan</Text>
                  <Text style={s.body}>
                    Play for the C North Stars and D Foxes. See both teams and a D goalie shift in one
                    schedule.
                  </Text>
                  <Button
                    title="Try member demo"
                    disabled={busy}
                    onPress={() => run(() => tryDemo(false))}
                  />
                </View>
                <View style={s.card}>
                  <Text style={s.heading}>Jamie Ellis</Text>
                  <Text style={s.body}>
                    Play for the C Ice Cats and D Foxes. Practice scoring a separate Owls vs Comets game
                    on this device.
                  </Text>
                  <Button
                    title="Try scorekeeper demo"
                    disabled={busy}
                    onPress={() => run(() => tryDemo(true))}
                  />
                </View>
              </>
            ) : pending ? (
              <>
                <Field
                  label="New password"
                  value={next}
                  onChangeText={setNext}
                  secret
                  autoComplete="new-password"
                />
                <Field label="Confirm new password" value={confirm} onChangeText={setConfirm} secret />
                {!pending.hasSecurityQuestion && (
                  <>
                    <Field label="Recovery question" value={question} onChangeText={setQuestion} />
                    <Field label="Answer" value={answer} onChangeText={setAnswer} secret />
                  </>
                )}
              </>
            ) : (
              <>
                <Field
                  label="Username or email"
                  value={username}
                  onChangeText={setUsername}
                  autoComplete="username"
                />
                <Field
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  secret
                  autoComplete="current-password"
                  onSubmitEditing={() => run(signIn)}
                />
              </>
            )}
            {!!base && (
              <Button
                disabled={busy}
                title={busy ? 'Please wait…' : pending ? 'Save and continue' : 'Sign in'}
                onPress={() => run(signIn)}
              />
            )}
          </>
        )}
        <Button
          title="Privacy policy"
          secondary
          onPress={() => run(() => openWebsite(privacyUrl(base)))}
        />
        {!!error && (
          <Text accessibilityRole="alert" style={s.body}>
            {error}
          </Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
