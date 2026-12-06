import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

const _supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const _anonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
const _apiUrl = String.fromEnvironment('API_URL');
const _emailLoginSetting = String.fromEnvironment('OWNER_EMAIL_LOGIN');
const _emailLogin = _emailLoginSetting == 'true';
const _notRegistered = 'You are not registered as an owner for this store';
const _wakelockChannel = MethodChannel('com.parthfashion.parth_loyalty/wakelock');
final _messenger = GlobalKey<ScaffoldMessengerState>();
GoTrueClient get _auth => Supabase.instance.client.auth;

Future<void> _setKeepScreenOn(bool enabled) async {
  try {
    await _wakelockChannel.invokeMethod<void>('setKeepScreenOn', {'enabled': enabled});
  } on MissingPluginException {
    // Ignored on unsupported platforms or widget tests.
  } on PlatformException {
    // Ignored if window flags cannot be updated.
  }
}

bool _isLocalOrIpHost(String host) {
  final lower = host.toLowerCase();
  if (lower == 'localhost' || lower == '::1' || lower == '[::1]') return true;
  if (RegExp(r'^\d{1,3}(\.\d{1,3}){3}$').hasMatch(lower)) return true;
  return false;
}

bool _isHttpUrl(String value, {bool requireHttps = false, bool forbidIpOrLocal = false}) {
  if (value.contains('PASTE_')) return false;
  final uri = Uri.tryParse(value);
  if (uri == null || uri.host.isEmpty) return false;
  if (requireHttps && uri.scheme != 'https') return false;
  if (!['http', 'https'].contains(uri.scheme)) return false;
  if (forbidIpOrLocal && _isLocalOrIpHost(uri.host)) return false;
  return true;
}

bool _isPublicKey(String value) {
  if (value.contains('PASTE_')) return false;
  const prefix = 'sb_publishable_';
  if (value.startsWith(prefix)) return value.length > prefix.length;
  final parts = value.split('.');
  if (parts.length != 3 ||
      parts.any((part) => !RegExp(r'^[\w-]+$').hasMatch(part))) {
    return false;
  }
  try {
    final payload = jsonDecode(
      utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))),
    );
    return payload is Map<String, dynamic> && payload['role'] == 'anon';
  } on FormatException {
    return false;
  }
}

Future<void> runOwnerApp() async {
  WidgetsFlutterBinding.ensureInitialized();
  final invalid = [
    if (!_isHttpUrl(_supabaseUrl, requireHttps: kReleaseMode)) 'SUPABASE_URL',
    if (!_isPublicKey(_anonKey)) 'SUPABASE_ANON_KEY',
    if (!_isHttpUrl(
      _apiUrl,
      requireHttps: kReleaseMode,
      forbidIpOrLocal: kReleaseMode,
    ))
      'API_URL',
    if (!['true', 'false'].contains(_emailLoginSetting)) 'OWNER_EMAIL_LOGIN',
  ];
  if (invalid.isNotEmpty) {
    runApp(
      MaterialApp(
        home: Scaffold(
          body: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: ListView(
                children: [
                  const Text(
                    'Owner app setup required',
                    style: TextStyle(fontSize: 24),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'Fix these fields in dart_defines: ${invalid.join(', ')}.',
                  ),
                  const Text('Use an anon or publishable Supabase key.'),
                  if (kReleaseMode)
                    const Text(
                      'Release builds require https URLs and a public API domain (no http or LAN IPs).',
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    return;
  }
  await Supabase.initialize(url: _supabaseUrl, publishableKey: _anonKey);
  runApp(const ProviderScope(child: OwnerApp()));
}

final _routerProvider = Provider<GoRouter>((ref) {
  final sessionChanges = ValueNotifier<Session?>(_auth.currentSession);
  final subscription = _auth.onAuthStateChange.listen(
    (event) => sessionChanges.value = event.session,
    onError: (Object error) {},
  );
  final router = GoRouter(
    initialLocation: '/lookup',
    refreshListenable: sessionChanges,
    redirect: (context, state) {
      final path = state.uri.path;
      if (sessionChanges.value == null) {
        return path == '/login' ? null : '/login';
      }
      if (path == '/login' ||
          (path == '/card' && state.extra is! LoyaltyCard)) {
        return '/lookup';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(path: '/lookup', builder: (_, _) => const LookupScreen()),
      GoRoute(
        path: '/card',
        builder: (_, state) => CardScreen(card: state.extra! as LoyaltyCard),
      ),
    ],
  );
  ref.onDispose(() {
    unawaited(subscription.cancel());
    router.dispose();
    sessionChanges.dispose();
  });
  return router;
});

final _apiProvider = Provider<Dio>((ref) {
  final dio = Dio(
    BaseOptions(
      baseUrl: _apiUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 15),
      sendTimeout: const Duration(seconds: 15),
    ),
  );
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (options, handler) {
        final session = _auth.currentSession;
        if (session != null) {
          options.headers['Authorization'] = 'Bearer ${session.accessToken}';
        }
        handler.next(options);
      },
      onError: (error, handler) async {
        final status = error.response?.statusCode;
        final bearer = error.requestOptions.headers['Authorization'];
        final session = _auth.currentSession;
        if (status == 403 ||
            (status == 401 && bearer == 'Bearer ${session?.accessToken}')) {
          _messenger.currentState?.showSnackBar(
            SnackBar(
              content: Text(
                status == 403
                    ? _notRegistered
                    : 'Your session expired. Sign in again.',
              ),
              duration: const Duration(seconds: 7),
            ),
          );
          try {
            await _auth.signOut(scope: SignOutScope.local);
          } on AuthException {
            // The local session may have already been removed by another request.
          }
        }
        handler.next(error);
      },
    ),
  );
  ref.onDispose(() => dio.close(force: true));
  return dio;
});

class OwnerApp extends ConsumerWidget {
  const OwnerApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => MaterialApp.router(
    title: 'Store loyalty',
    scaffoldMessengerKey: _messenger,
    routerConfig: ref.watch(_routerProvider),
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff702238)),
      scaffoldBackgroundColor: const Color(0xfffffaf3),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
      ),
      inputDecorationTheme: const InputDecorationTheme(
        border: OutlineInputBorder(),
      ),
    ),
  );
}

class CashierPage extends StatelessWidget {
  const CashierPage({
    super.key,
    required this.title,
    required this.children,
    this.actions,
  });
  final String title;
  final List<Widget> children;
  final List<Widget>? actions;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(title), actions: actions),
    body: SafeArea(
      child: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 530),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.all(24),
            children: children,
          ),
        ),
      ),
    ),
  );
}

class InlineError extends StatelessWidget {
  const InlineError(this.message, {super.key});
  final String? message;

  @override
  Widget build(BuildContext context) {
    final text = message;
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Semantics(
        liveRegion: true,
        child: Text(
          text,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      ),
    );
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _identity = TextEditingController();
  final _secret = TextEditingController();
  String? _phone;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _identity.dispose();
    _secret.dispose();
    super.dispose();
  }

  Future<void> _submit({bool resend = false}) async {
    if (_busy) return;
    final identity = _identity.text.trim();
    final secret = _secret.text.trim();
    final phone = _phone;
    if (_emailLogin && (!identity.contains('@') || _secret.text.isEmpty)) {
      setState(() => _error = 'Enter your email and password.');
      return;
    }
    if (!_emailLogin &&
        phone == null &&
        !RegExp(r'^[0-9]{10}$').hasMatch(identity)) {
      setState(() => _error = 'Enter your 10-digit mobile number.');
      return;
    }
    if (!_emailLogin &&
        phone != null &&
        !resend &&
        !RegExp(r'^[0-9]{6}$').hasMatch(secret)) {
      setState(() => _error = 'Enter the 6-digit SMS code.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_emailLogin) {
        await _auth.signInWithPassword(email: identity, password: _secret.text);
      } else if (phone == null || resend) {
        final destination = phone ?? '+91$identity';
        await _auth.signInWithOtp(phone: destination, shouldCreateUser: false);
        if (mounted) {
          setState(() => _phone = destination);
          if (resend) {
            _secret.clear();
            _messenger.currentState?.showSnackBar(
              const SnackBar(content: Text('New code sent')),
            );
          }
        }
      } else {
        await _auth.verifyOTP(phone: phone, token: secret, type: OtpType.sms);
      }
    } on AuthException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = 'Sign-in failed. Check your connection and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final otp = _phone != null;
    return CashierPage(
      title: otp ? 'Verify phone' : 'Owner sign-in',
      children: [
        if (otp) ...[
          Text('Enter the SMS code sent to $_phone.'),
          const SizedBox(height: 16),
        ] else
          TextField(
            key: const ValueKey('identity'),
            controller: _identity,
            enabled: !_busy,
            keyboardType: _emailLogin
                ? TextInputType.emailAddress
                : TextInputType.phone,
            inputFormatters: _emailLogin
                ? null
                : [FilteringTextInputFormatter.digitsOnly],
            maxLength: _emailLogin ? null : 10,
            decoration: InputDecoration(
              labelText: _emailLogin ? 'Email address' : 'Mobile number',
              prefixText: _emailLogin ? null : '+91 ',
              floatingLabelBehavior: _emailLogin
                  ? FloatingLabelBehavior.auto
                  : FloatingLabelBehavior.always,
            ),
            onSubmitted: _emailLogin ? null : (_) => _submit(),
          ),
        if (_emailLogin || otp) ...[
          if (_emailLogin) const SizedBox(height: 12),
          TextField(
            key: ValueKey(otp ? 'otp' : 'password'),
            controller: _secret,
            enabled: !_busy,
            keyboardType: otp
                ? TextInputType.number
                : TextInputType.visiblePassword,
            autofillHints: otp
                ? [AutofillHints.oneTimeCode]
                : [AutofillHints.password],
            obscureText: !otp,
            inputFormatters: otp
                ? [FilteringTextInputFormatter.digitsOnly]
                : null,
            maxLength: otp ? 6 : null,
            decoration: InputDecoration(
              labelText: otp ? 'SMS code' : 'Password',
            ),
            onSubmitted: (_) => _submit(),
          ),
        ],
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : () => _submit(),
          child: Text(
            _busy
                ? 'Please wait…'
                : otp
                ? 'Verify code'
                : _emailLogin
                ? 'Sign in'
                : 'Send SMS code',
          ),
        ),
        if (otp) ...[
          TextButton(
            onPressed: _busy ? null : () => _submit(resend: true),
            child: const Text('Resend code'),
          ),
          TextButton(
            onPressed: _busy
                ? null
                : () => setState(() {
                    _phone = null;
                    _error = null;
                    _secret.clear();
                  }),
            child: const Text('Change phone number'),
          ),
        ],
        InlineError(_error),
      ],
    );
  }
}

class LoyaltyCard {
  LoyaltyCard.fromJson(Map<String, dynamic> json)
    : id = json['card_id'] as String,
      name = json['customer_name'] as String,
      stamps = json['stamps'] as int,
      required = json['stamps_required'] as int,
      giftReady = json['gift_ready'] as bool,
      cycle = json['cycle'] as int;

  final String id;
  final String name;
  final int stamps;
  final int required;
  final bool giftReady;
  final int cycle;
}

String _requestMessage(DioException error) {
  final response = error.response;
  final status = response?.statusCode;
  if (status == 401) return 'Your session expired. Sign in again.';
  if (status == 403) return _notRegistered;
  if (status == 404) return 'Code not found';
  if (error.type == DioExceptionType.connectionError) {
    return 'No internet connection. Check Wi-Fi or mobile data and try again.';
  }
  if (error.type == DioExceptionType.connectionTimeout ||
      error.type == DioExceptionType.sendTimeout ||
      error.type == DioExceptionType.receiveTimeout) {
    return 'API unreachable or timed out. Check your connection and try again.';
  }
  if (status != null && status >= 500) {
    return 'Server error. Try again in a moment.';
  }
  final data = response?.data;
  if (data is Map && data['message'] is String) {
    return data['message'] as String;
  }
  return 'Request failed. Check your connection and try again.';
}

class LookupScreen extends ConsumerStatefulWidget {
  const LookupScreen({super.key});

  @override
  ConsumerState<LookupScreen> createState() => _LookupScreenState();
}

class _LookupScreenState extends ConsumerState<LookupScreen> {
  final _code = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _lookup() async {
    if (_busy) return;
    final code = _code.text;
    if (!RegExp(r'^[0-9]{6}$').hasMatch(code)) {
      setState(() => _error = 'Enter the customer’s 6-digit code.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final response = await ref
          .read(_apiProvider)
          .post<Map<String, dynamic>>('/owner/lookup', data: {'code': code});
      final card = LoyaltyCard.fromJson(response.data!);
      if (mounted) {
        _code.clear();
        unawaited(context.push<void>('/card', extra: card));
      }
    } on DioException catch (error) {
      if (mounted) setState(() => _error = _requestMessage(error));
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Couldn’t read the card. Try again.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _showChangePasswordDialog() async {
    final passwordController = TextEditingController();
    final confirmController = TextEditingController();
    String? dialogError;
    var saving = false;

    await showDialog<void>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('Change password'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: passwordController,
                enabled: !saving,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'New password'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: confirmController,
                enabled: !saving,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Confirm password'),
              ),
              InlineError(dialogError),
            ],
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.of(dialogContext).pop(),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      final next = passwordController.text;
                      if (next.length < 8) {
                        setDialogState(
                          () => dialogError = 'Use at least 8 characters.',
                        );
                        return;
                      }
                      if (next != confirmController.text) {
                        setDialogState(
                          () => dialogError = 'Passwords do not match.',
                        );
                        return;
                      }
                      setDialogState(() {
                        saving = true;
                        dialogError = null;
                      });
                      try {
                        await _auth.updateUser(UserAttributes(password: next));
                        if (dialogContext.mounted) {
                          Navigator.of(dialogContext).pop();
                        }
                        _messenger.currentState?.showSnackBar(
                          const SnackBar(content: Text('Password updated')),
                        );
                      } on AuthException catch (error) {
                        if (dialogContext.mounted) {
                          setDialogState(() {
                            saving = false;
                            dialogError = error.message;
                          });
                        }
                      } catch (_) {
                        if (dialogContext.mounted) {
                          setDialogState(() {
                            saving = false;
                            dialogError =
                                'Could not update password. Check your connection.';
                          });
                        }
                      }
                    },
              child: Text(saving ? 'Saving…' : 'Update'),
            ),
          ],
        ),
      ),
    );
    passwordController.dispose();
    confirmController.dispose();
  }

  Future<void> _signOut() async {
    try {
      await _auth.signOut(scope: SignOutScope.local);
    } on AuthException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  @override
  Widget build(BuildContext context) => CashierPage(
    title: 'Find a loyalty card',
    actions: [
      PopupMenuButton<String>(
        tooltip: 'Settings',
        icon: const Icon(Icons.settings),
        enabled: !_busy,
        onSelected: (value) {
          if (value == 'password') {
            unawaited(_showChangePasswordDialog());
          } else if (value == 'signout') {
            unawaited(_signOut());
          }
        },
        itemBuilder: (_) => const [
          PopupMenuItem(
            value: 'password',
            child: ListTile(
              leading: Icon(Icons.lock_reset),
              title: Text('Change password'),
              contentPadding: EdgeInsets.zero,
            ),
          ),
          PopupMenuItem(
            value: 'signout',
            child: ListTile(
              leading: Icon(Icons.logout),
              title: Text('Sign out'),
              contentPadding: EdgeInsets.zero,
            ),
          ),
        ],
      ),
    ],
    children: [
      TextField(
        controller: _code,
        autofocus: true,
        enabled: !_busy,
        keyboardType: TextInputType.number,
        textAlign: TextAlign.center,
        style: const TextStyle(
          fontSize: 36,
          letterSpacing: 6,
          fontWeight: FontWeight.bold,
        ),
        maxLength: 6,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        decoration: const InputDecoration(
          labelText: 'Customer code',
          counterText: '',
        ),
        onSubmitted: (_) => _lookup(),
      ),
      const SizedBox(height: 16),
      FilledButton(
        onPressed: _busy ? null : _lookup,
        child: Text(_busy ? 'Looking up…' : 'Find card'),
      ),
      InlineError(_error),
    ],
  );
}

enum CardAction {
  stamp('Add stamp'),
  undo('Undo last stamp'),
  redeem('Mark redeemed');

  const CardAction(this.label);
  final String label;
}

class CardScreen extends ConsumerStatefulWidget {
  const CardScreen({super.key, required this.card});
  final LoyaltyCard card;

  @override
  ConsumerState<CardScreen> createState() => _CardScreenState();
}

class _CardScreenState extends ConsumerState<CardScreen> {
  late LoyaltyCard _card = widget.card;
  (CardAction, String)? _pending;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    unawaited(_setKeepScreenOn(true));
  }

  @override
  void dispose() {
    unawaited(_setKeepScreenOn(false));
    super.dispose();
  }

  Future<void> _start(CardAction action) async {
    if (_busy || _pending != null) return;
    if (action != CardAction.stamp) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(action.label),
          content: Text(
            action == CardAction.undo
                ? 'Remove the last stamp from this cycle?'
                : 'Confirm that you handed the customer their gift. This starts a new cycle.',
          ),
          actions: [
            TextButton(
              onPressed: () => context.pop(false),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () => context.pop(true),
              child: const Text('Confirm'),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted || _busy || _pending != null) return;
    }
    _pending = (action, const Uuid().v4());
    await _send();
  }

  Future<void> _send() async {
    final pending = _pending;
    if (_busy || pending == null) return;
    final (action, key) = pending;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final response = await ref
          .read(_apiProvider)
          .post<Map<String, dynamic>>(
            '/owner/${action.name}',
            data: {'card_id': _card.id},
            options: Options(headers: {'Idempotency-Key': key}),
          );
      final updated = LoyaltyCard.fromJson(response.data!);
      unawaited(HapticFeedback.mediumImpact());
      if (mounted) {
        setState(() {
          _card = updated;
          _pending = null;
        });
      }
    } on DioException catch (error) {
      final status = error.response?.statusCode;
      if (mounted) {
        setState(() {
          _error = _requestMessage(error);
          if (status != null &&
              status >= 400 &&
              status < 500 &&
              status != 408 &&
              status != 429) {
            _pending = null;
          }
        });
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = 'Couldn’t confirm the update. Retry this request.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final blocked = _busy || _pending != null;
    return PopScope(
      canPop: !blocked,
      child: CashierPage(
        title: 'Loyalty card',
        children: [
          Text(_card.name, style: Theme.of(context).textTheme.headlineMedium),
          Text('Cycle ${_card.cycle}'),
          const SizedBox(height: 16),
          Semantics(
            label: '${_card.stamps} of ${_card.required} stamps',
            child: ExcludeSemantics(
              child: GridView.builder(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                  maxCrossAxisExtent: 78,
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                ),
                itemCount: _card.required,
                itemBuilder: (context, index) {
                  final last = index == _card.required - 1;
                  final filled =
                      index < _card.stamps || (last && _card.giftReady);
                  return DecoratedBox(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: filled ? colors.primary : colors.surface,
                      border: Border.all(
                        color: filled ? colors.primary : colors.outline,
                      ),
                    ),
                    child: Icon(
                      last
                          ? Icons.card_giftcard
                          : filled
                          ? Icons.check
                          : Icons.circle_outlined,
                      color: filled ? colors.onPrimary : colors.onSurface,
                    ),
                  );
                },
              ),
            ),
          ),
          const SizedBox(height: 20),
          if (_card.giftReady) ...[
            Semantics(
              liveRegion: true,
              child: Container(
                color: colors.tertiaryContainer,
                padding: const EdgeInsets.all(16),
                child: Text(
                  'Gift ready',
                  style: TextStyle(
                    color: colors.onTertiaryContainer,
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 12),
          ],
          FilledButton(
            onPressed: blocked
                ? null
                : () => _start(
                    _card.giftReady ? CardAction.redeem : CardAction.stamp,
                  ),
            child: Text(
              _card.giftReady
                  ? CardAction.redeem.label
                  : CardAction.stamp.label,
            ),
          ),
          if (_card.stamps > 0)
            TextButton(
              onPressed: blocked ? null : () => _start(CardAction.undo),
              child: Text(CardAction.undo.label),
            ),
          if (_busy) const LinearProgressIndicator(),
          if (!_busy && _pending != null)
            OutlinedButton(
              onPressed: _send,
              child: Text('Retry: ${_pending!.$1.label}'),
            ),
          InlineError(_error),
        ],
      ),
    );
  }
}
