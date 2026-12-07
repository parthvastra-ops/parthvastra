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

import 'auth_helpers.dart';
import 'owner_theme.dart';

export 'owner_theme.dart'
    show
        GoogleGMark,
        OwnerColors,
        OwnerRadius,
        OwnerSpace,
        ParthVastraBrand,
        buildOwnerTheme,
        ownerBrandLogoAsset,
        ownerBrandName;

const _supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const _anonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
const _apiUrl = String.fromEnvironment('API_URL');
const _emailLoginSetting = String.fromEnvironment('OWNER_EMAIL_LOGIN');
const _emailLogin = _emailLoginSetting == 'true';
const _phoneLoginSetting = String.fromEnvironment(
  'OWNER_PHONE_LOGIN',
  defaultValue: 'false',
);
const _phoneLogin = _phoneLoginSetting == 'true';
const _notRegistered = ownerOnlyMessage;
const _wakelockChannel = MethodChannel(
  'com.parthfashion.parth_loyalty/wakelock',
);
final _messenger = GlobalKey<ScaffoldMessengerState>();
GoTrueClient get _auth => Supabase.instance.client.auth;

final authGatewayProvider = Provider<OwnerAuthGateway>(
  (ref) => SupabaseOwnerAuthGateway(),
);

final authFlagsProvider = Provider<({bool email, bool phone})>(
  (ref) => (email: _emailLogin, phone: _phoneLogin),
);

final authNoticeProvider = Provider<ValueNotifier<String?>>((ref) {
  final notifier = ValueNotifier<String?>(null);
  ref.onDispose(notifier.dispose);
  return notifier;
});

final verifiedOwnerProvider = Provider<ValueNotifier<String?>>((ref) {
  final notifier = ValueNotifier<String?>(null);
  ref.onDispose(notifier.dispose);
  return notifier;
});

Future<void> _setKeepScreenOn(bool enabled) async {
  try {
    await _wakelockChannel.invokeMethod<void>('setKeepScreenOn', {
      'enabled': enabled,
    });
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

bool _isHttpUrl(
  String value, {
  bool requireHttps = false,
  bool forbidIpOrLocal = false,
}) {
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
    if (!['true', 'false'].contains(_phoneLoginSetting)) 'OWNER_PHONE_LOGIN',
    if (['true', 'false'].contains(_emailLoginSetting) &&
        ['true', 'false'].contains(_phoneLoginSetting) &&
        !_emailLogin &&
        !_phoneLogin)
      'OWNER_EMAIL_LOGIN / OWNER_PHONE_LOGIN (enable at least one)',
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
  final verifiedOwner = ref.read(verifiedOwnerProvider);
  final authNotice = ref.read(authNoticeProvider);
  final subscription = _auth.onAuthStateChange.listen(
    (event) {
      if (event.session == null) {
        verifiedOwner.value = null;
      } else if (verifiedOwner.value != event.session!.user.id) {
        verifiedOwner.value = null;
      }
      sessionChanges.value = event.session;
    },
    onError: (Object error) {
      authNotice.value = error is AuthException && error.message.trim().isNotEmpty
          ? error.message
          : 'Google sign-in didn’t finish. Try again.';
    },
  );
  final refresh = Listenable.merge([sessionChanges, verifiedOwner]);
  final router = GoRouter(
    initialLocation: '/verify',
    refreshListenable: refresh,
    redirect: (context, state) {
      final session = sessionChanges.value;
      final path = state.uri.path;
      if (session == null) {
        return path == '/login' ? null : '/login';
      }
      if (verifiedOwner.value != session.user.id) {
        return path == '/verify' ? null : '/verify';
      }
      if (path == '/login' ||
          path == '/verify' ||
          (path == '/card' && state.extra is! LoyaltyCard)) {
        return '/lookup';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(path: '/verify', builder: (_, _) => const VerifyAccessScreen()),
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

final apiProvider = Provider<Dio>((ref) {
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
          final message = status == 403
              ? _notRegistered
              : 'Your session expired. Sign in again.';
          ref.read(authNoticeProvider).value = message;
          ref.read(verifiedOwnerProvider).value = null;
          _messenger.currentState?.showSnackBar(
            SnackBar(
              content: Text(message),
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
    title: ownerBrandName,
    scaffoldMessengerKey: _messenger,
    routerConfig: ref.watch(_routerProvider),
    theme: buildOwnerTheme(),
  );
}

class CashierPage extends StatelessWidget {
  const CashierPage({
    super.key,
    this.title,
    this.titleWidget,
    required this.children,
    this.actions,
    this.padding = const EdgeInsets.symmetric(
      horizontal: OwnerSpace.s24,
      vertical: OwnerSpace.s16,
    ),
  });
  final String? title;
  final Widget? titleWidget;
  final List<Widget> children;
  final List<Widget>? actions;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final headerTitle =
        titleWidget ??
        (title == null
            ? null
            : Text(
                title!,
                style: const TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w600,
                  color: OwnerColors.ink,
                ),
              ));

    return Scaffold(
      appBar: headerTitle == null && (actions == null || actions!.isEmpty)
          ? null
          : AppBar(title: headerTitle, actions: actions),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: padding,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: children,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class InlineError extends StatelessWidget {
  const InlineError(this.message, {super.key});
  final String? message;

  @override
  Widget build(BuildContext context) {
    final text = message;
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: OwnerSpace.s16),
      child: Semantics(
        liveRegion: true,
        child: Container(
          padding: const EdgeInsets.symmetric(
            horizontal: OwnerSpace.s12,
            vertical: OwnerSpace.s12,
          ),
          decoration: BoxDecoration(
            color: OwnerColors.surface,
            borderRadius: BorderRadius.circular(OwnerRadius.control),
            border: Border.all(color: OwnerColors.error.withValues(alpha: 0.45)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.error_outline,
                size: 18,
                color: OwnerColors.error,
              ),
              const SizedBox(width: OwnerSpace.s8),
              Expanded(
                child: Text(
                  text,
                  style: const TextStyle(
                    color: OwnerColors.error,
                    fontSize: 13.5,
                    height: 1.4,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class OtpCodeField extends StatefulWidget {
  const OtpCodeField({
    required this.fieldKey,
    required this.controller,
    required this.enabled,
    this.hasError = false,
    this.onSubmitted,
    super.key,
  });

  final Key fieldKey;
  final TextEditingController controller;
  final bool enabled;
  final bool hasError;
  final VoidCallback? onSubmitted;

  @override
  State<OtpCodeField> createState() => _OtpCodeFieldState();
}

class _OtpCodeFieldState extends State<OtpCodeField> {
  final _focusNode = FocusNode();

  @override
  void dispose() {
    _focusNode.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Semantics(
      label: '6-digit SMS code',
      child: Stack(
        alignment: Alignment.center,
        children: [
          ListenableBuilder(
            listenable: Listenable.merge([widget.controller, _focusNode]),
            builder: (context, _) {
              final text = widget.controller.text;
              final activeIndex = text.length.clamp(0, 5);
              return Row(
                children: List.generate(6, (index) {
                  final hasChar = index < text.length;
                  final isActive =
                      _focusNode.hasFocus &&
                      widget.enabled &&
                      index == activeIndex;
                  final borderColor = widget.hasError
                      ? colors.error
                      : isActive
                      ? OwnerColors.primary
                      : hasChar
                      ? OwnerColors.primary.withValues(alpha: 0.55)
                      : OwnerColors.border;
                  final fillColor = !widget.enabled
                      ? OwnerColors.bg
                      : OwnerColors.surface;

                  return Expanded(
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 52),
                      margin: EdgeInsets.only(left: index == 0 ? 0 : 8),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: fillColor,
                        borderRadius: BorderRadius.circular(OwnerRadius.control),
                        border: Border.all(
                          color: borderColor,
                          width: isActive ? 2 : 1,
                        ),
                      ),
                      child: hasChar
                          ? Text(
                              text[index],
                              style: const TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                                color: OwnerColors.ink,
                                fontFeatures: [FontFeature.tabularFigures()],
                              ),
                            )
                          : isActive
                          ? Container(width: 2, height: 22, color: OwnerColors.primary)
                          : Container(
                              width: 6,
                              height: 6,
                              decoration: const BoxDecoration(
                                shape: BoxShape.circle,
                                color: OwnerColors.border,
                              ),
                            ),
                    ),
                  );
                }),
              );
            },
          ),
          Positioned.fill(
            child: TextField(
              key: widget.fieldKey,
              focusNode: _focusNode,
              controller: widget.controller,
              enabled: widget.enabled,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              maxLength: 6,
              enableInteractiveSelection: false,
              showCursor: false,
              cursorColor: Colors.transparent,
              style: const TextStyle(color: Colors.transparent, fontSize: 20),
              decoration: const InputDecoration(
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                disabledBorder: InputBorder.none,
                filled: false,
                counterText: '',
                contentPadding: EdgeInsets.zero,
              ),
              onSubmitted: (_) => widget.onSubmitted?.call(),
            ),
          ),
        ],
      ),
    );
  }
}

class OtpResendRow extends StatelessWidget {
  const OtpResendRow({
    required this.buttonKey,
    required this.cooldown,
    required this.busy,
    required this.onResend,
    super.key,
  });

  final Key buttonKey;
  final ResendCooldown cooldown;
  final bool busy;
  final VoidCallback onResend;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: cooldown,
      builder: (context, _) {
        final active = cooldown.isActive;
        return Container(
          padding: const EdgeInsets.symmetric(
            horizontal: OwnerSpace.s12,
            vertical: OwnerSpace.s4,
          ),
          decoration: BoxDecoration(
            color: OwnerColors.surface,
            borderRadius: BorderRadius.circular(OwnerRadius.control),
            border: Border.all(color: OwnerColors.border),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                active ? Icons.schedule : Icons.refresh,
                size: 16,
                color: active ? OwnerColors.muted : OwnerColors.primary,
              ),
              const SizedBox(width: OwnerSpace.s4),
              Flexible(
                child: TextButton(
                  key: buttonKey,
                  onPressed: (busy || !cooldown.canResend) ? null : onResend,
                  child: Text(
                    active
                        ? 'Resend code in ${cooldown.remainingSeconds}s'
                        : 'Resend code',
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

enum _AuthMethod { email, mobile }

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  final _cooldown = ResendCooldown();
  _AuthMethod? _selectedMethod;
  String? _pendingPhone;
  String? _error;
  bool _busy = false;
  bool _googleBusy = false;

  _AuthMethod _effectiveMethod(({bool email, bool phone}) flags) {
    if (flags.email && flags.phone) {
      return _selectedMethod ?? _AuthMethod.email;
    }
    return flags.phone ? _AuthMethod.mobile : _AuthMethod.email;
  }

  void _showNotice(String text) {
    (_messenger.currentState ?? ScaffoldMessenger.maybeOf(context))
        ?.showSnackBar(SnackBar(content: Text(text)));
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _phoneController.dispose();
    _otpController.dispose();
    _cooldown.dispose();
    super.dispose();
  }

  Future<void> _submitEmail() async {
    if (_busy) return;
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    ref.read(authNoticeProvider).value = null;
    if (!email.contains('@') || password.isEmpty) {
      setState(() => _error = 'Enter your email and password.');
      return;
    }
    setState(() {
      _busy = true;
      _googleBusy = false;
      _error = null;
    });
    try {
      await ref
          .read(authGatewayProvider)
          .signInWithPassword(email: email, password: password);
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

  Future<void> _submitGoogle() async {
    if (_busy) return;
    ref.read(authNoticeProvider).value = null;
    setState(() {
      _busy = true;
      _googleBusy = true;
      _error = null;
    });
    try {
      await ref.read(authGatewayProvider).signInWithGoogle();
    } on AuthException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => _error =
              'Google sign-in couldn’t start. Check your connection and try again.',
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _googleBusy = false;
        });
      }
    }
  }

  Future<void> _sendOtp({bool resend = false}) async {
    if (_busy) return;
    if (resend && !_cooldown.canResend) return;
    final destination = resend
        ? _pendingPhone
        : normalizeIndianPhone(_phoneController.text);
    if (destination == null) {
      setState(
        () => _error =
            'Enter a valid 10-digit Indian mobile number starting with 6–9.',
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authGatewayProvider)
          .signInWithOtp(phone: destination, shouldCreateUser: false);
      if (mounted) {
        _cooldown.start();
        setState(() => _pendingPhone = destination);
        if (resend) {
          _otpController.clear();
          _showNotice('New code sent');
        }
      }
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = mapPhoneAuthError(error, isVerify: false));
      }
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

  Future<void> _verifyOtp() async {
    if (_busy) return;
    final phone = _pendingPhone;
    if (phone == null) return;
    final code = _otpController.text.trim();
    if (!RegExp(r'^[0-9]{6}$').hasMatch(code)) {
      setState(() => _error = 'Enter the 6-digit SMS code.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authGatewayProvider)
          .verifySmsOtp(phone: phone, token: code);
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = mapPhoneAuthError(error, isVerify: true));
      }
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

  void _selectMethod(_AuthMethod method) {
    setState(() {
      _selectedMethod = method;
      _pendingPhone = null;
      _error = null;
      _otpController.clear();
      _cooldown.reset();
    });
  }

  @override
  Widget build(BuildContext context) {
    final flags = ref.watch(authFlagsProvider);
    final method = _effectiveMethod(flags);
    final isMobile = flags.phone && method == _AuthMethod.mobile;
    final otp = isMobile && _pendingPhone != null;

    if (otp) {
      return CashierPage(
        titleWidget: const ParthVastraBrand(),
        children: [
          Container(
            padding: const EdgeInsets.all(OwnerSpace.s16),
            decoration: BoxDecoration(
              color: OwnerColors.surface,
              borderRadius: BorderRadius.circular(OwnerRadius.control),
              border: Border.all(color: OwnerColors.border),
            ),
            child: Row(
              children: [
                const Icon(Icons.sms_outlined, color: OwnerColors.primary),
                const SizedBox(width: OwnerSpace.s12),
                Expanded(
                  child: Text(
                    'Enter the 6-digit SMS code sent to $_pendingPhone.',
                    style: const TextStyle(
                      color: OwnerColors.ink,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: OwnerSpace.s16),
          OtpCodeField(
            fieldKey: const ValueKey('otp_input'),
            controller: _otpController,
            enabled: !_busy,
            hasError: _error != null,
            onSubmitted: _verifyOtp,
          ),
          const SizedBox(height: OwnerSpace.s16),
          FilledButton(
            key: const ValueKey('verify_otp_button'),
            onPressed: _busy ? null : _verifyOtp,
            child: Text(_busy ? 'Please wait…' : 'Verify code'),
          ),
          const SizedBox(height: OwnerSpace.s12),
          OtpResendRow(
            buttonKey: const ValueKey('resend_otp_button'),
            cooldown: _cooldown,
            busy: _busy,
            onResend: () => _sendOtp(resend: true),
          ),
          const SizedBox(height: OwnerSpace.s4),
          TextButton(
            key: const ValueKey('change_phone_button'),
            onPressed: _busy
                ? null
                : () => setState(() {
                    _pendingPhone = null;
                    _error = null;
                    _otpController.clear();
                    _cooldown.reset();
                  }),
            child: const Text('Change phone number'),
          ),
          InlineError(_error),
        ],
      );
    }

    return CashierPage(
      padding: const EdgeInsets.symmetric(
        horizontal: OwnerSpace.s24,
        vertical: OwnerSpace.s32,
      ),
      children: [
        const SizedBox(height: OwnerSpace.s8),
        const ParthVastraBrand(fontSize: 22),
        const SizedBox(height: OwnerSpace.s8),
        const Text(
          'Staff sign in',
          style: TextStyle(
            fontSize: 28,
            fontWeight: FontWeight.w700,
            letterSpacing: -0.4,
            color: OwnerColors.ink,
          ),
        ),
        const SizedBox(height: OwnerSpace.s24),
        if (flags.email && flags.phone) ...[
          SegmentedButton<_AuthMethod>(
            key: const ValueKey('auth_method_toggle'),
            segments: const [
              ButtonSegment<_AuthMethod>(
                value: _AuthMethod.email,
                label: Text('Email'),
                icon: Icon(Icons.email_outlined),
              ),
              ButtonSegment<_AuthMethod>(
                value: _AuthMethod.mobile,
                label: Text('Mobile'),
                icon: Icon(Icons.phone_android),
              ),
            ],
            selected: {method},
            onSelectionChanged: _busy
                ? null
                : (selection) => _selectMethod(selection.first),
          ),
          const SizedBox(height: OwnerSpace.s24),
        ],
        if (isMobile) ...[
          TextField(
            key: const ValueKey('phone_input'),
            controller: _phoneController,
            enabled: !_busy,
            keyboardType: TextInputType.phone,
            autofillHints: const [
              AutofillHints.telephoneNumberNational,
              AutofillHints.telephoneNumber,
            ],
            decoration: const InputDecoration(
              labelText: 'Mobile number',
              prefixText: '+91 ',
              floatingLabelBehavior: FloatingLabelBehavior.always,
              hintText: '9876543210',
              helperText: 'Registered 10-digit Indian staff number',
            ),
            onSubmitted: (_) => _sendOtp(),
          ),
          const SizedBox(height: OwnerSpace.s24),
          FilledButton(
            key: const ValueKey('send_otp_button'),
            onPressed: _busy ? null : () => _sendOtp(),
            child: Text(_busy ? 'Please wait…' : 'Send SMS code'),
          ),
        ] else ...[
          TextField(
            key: const ValueKey('email_input'),
            controller: _emailController,
            enabled: !_busy,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.email],
            decoration: const InputDecoration(labelText: 'Email'),
          ),
          const SizedBox(height: OwnerSpace.s16),
          TextField(
            key: const ValueKey('password_input'),
            controller: _passwordController,
            enabled: !_busy,
            keyboardType: TextInputType.visiblePassword,
            autofillHints: const [AutofillHints.password],
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Password'),
            onSubmitted: (_) => _submitEmail(),
          ),
          const SizedBox(height: OwnerSpace.s24),
          FilledButton(
            key: const ValueKey('email_signin_button'),
            onPressed: _busy ? null : _submitEmail,
            child: _busy && !_googleBusy
                ? const Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      ),
                      SizedBox(width: OwnerSpace.s8),
                      Flexible(child: Text('Signing in…')),
                    ],
                  )
                : const Text('Sign in'),
          ),
          const SizedBox(height: OwnerSpace.s16),
          const Row(
            children: [
              Expanded(child: Divider(color: OwnerColors.border)),
              Padding(
                padding: EdgeInsets.symmetric(horizontal: OwnerSpace.s12),
                child: Text(
                  'or',
                  style: TextStyle(fontSize: 13, color: OwnerColors.muted),
                ),
              ),
              Expanded(child: Divider(color: OwnerColors.border)),
            ],
          ),
          const SizedBox(height: OwnerSpace.s16),
          OutlinedButton(
            key: const ValueKey('google_signin_button'),
            onPressed: _busy ? null : _submitGoogle,
            style: OutlinedButton.styleFrom(
              backgroundColor: OwnerColors.surface,
              foregroundColor: OwnerColors.ink,
              side: const BorderSide(color: OwnerColors.border),
            ),
            child: _busy && _googleBusy
                ? const Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: OwnerColors.primary,
                        ),
                      ),
                      SizedBox(width: OwnerSpace.s12),
                      Flexible(child: Text('Opening Google…')),
                    ],
                  )
                : const Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      GoogleGMark(size: 20),
                      SizedBox(width: OwnerSpace.s12),
                      Flexible(child: Text('Continue with Google')),
                    ],
                  ),
          ),
        ],
        ValueListenableBuilder<String?>(
          valueListenable: ref.watch(authNoticeProvider),
          builder: (context, notice, _) => InlineError(_error ?? notice),
        ),
      ],
    );
  }
}

class VerifyAccessScreen extends ConsumerStatefulWidget {
  const VerifyAccessScreen({super.key, this.onVerified});

  final VoidCallback? onVerified;

  @override
  ConsumerState<VerifyAccessScreen> createState() => _VerifyAccessScreenState();
}

class _VerifyAccessScreenState extends ConsumerState<VerifyAccessScreen> {
  String? _error;
  bool _checking = true;

  @override
  void initState() {
    super.initState();
    unawaited(_verify());
  }

  Future<void> _verify() async {
    setState(() {
      _checking = true;
      _error = null;
    });
    try {
      final response = await ref
          .read(apiProvider)
          .get<Map<String, dynamic>>('/owner/me');
      final verifiedId =
          response.data?['user_id'] as String? ??
          ref.read(authGatewayProvider).currentUserId ??
          'verified';
      if (!mounted) return;
      ref.read(authNoticeProvider).value = null;
      ref.read(verifiedOwnerProvider).value = verifiedId;
      widget.onVerified?.call();
    } on DioException catch (error) {
      final status = error.response?.statusCode;
      if (status == 403 || status == 401) {
        final message = status == 403
            ? _notRegistered
            : 'Your session expired. Sign in again.';
        ref.read(authNoticeProvider).value = message;
        ref.read(verifiedOwnerProvider).value = null;
        try {
          await ref.read(authGatewayProvider).signOut();
        } on AuthException {
          // Session may already be cleared by the interceptor.
        }
        return;
      }
      if (mounted) {
        setState(() => _error = _verifyAccessMessage(error));
      }
    } catch (_) {
      if (mounted) {
        setState(() => _error = _serverUpdatingMessage);
      }
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  Future<void> _signOut() async {
    ref.read(authNoticeProvider).value = null;
    ref.read(verifiedOwnerProvider).value = null;
    try {
      await ref.read(authGatewayProvider).signOut();
    } on AuthException {
      // Ignore sign-out errors when returning to login.
    }
  }

  @override
  Widget build(BuildContext context) => CashierPage(
    padding: const EdgeInsets.symmetric(
      horizontal: OwnerSpace.s24,
      vertical: OwnerSpace.s48,
    ),
    children: [
      const ParthVastraBrand(fontSize: 22),
      const SizedBox(height: OwnerSpace.s8),
      const Text(
        'Checking owner access',
        style: TextStyle(
          fontSize: 26,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.4,
          color: OwnerColors.ink,
        ),
      ),
      const SizedBox(height: OwnerSpace.s16),
      if (_checking) ...[
        const LinearProgressIndicator(),
        const SizedBox(height: OwnerSpace.s12),
        const Text(
          'Confirming this account is the store owner…',
          style: TextStyle(fontSize: 14, color: OwnerColors.muted),
        ),
      ] else ...[
        InlineError(_error),
        const SizedBox(height: OwnerSpace.s16),
        FilledButton(
          key: const ValueKey('verify_retry_button'),
          onPressed: _verify,
          child: const Text('Try again'),
        ),
        const SizedBox(height: OwnerSpace.s12),
        OutlinedButton(
          key: const ValueKey('verify_signout_button'),
          onPressed: _signOut,
          child: const Text('Sign out'),
        ),
      ],
    ],
  );
}

class LoyaltyCard {
  const LoyaltyCard({
    required this.id,
    required this.name,
    required this.stamps,
    required this.required,
    required this.giftReady,
    required this.cycle,
  });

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

const String _serverUpdatingMessage =
    'Server is updating, try again in a minute';

String _verifyAccessMessage(DioException error) {
  final status = error.response?.statusCode;
  if (status == 401) return 'Your session expired. Sign in again.';
  if (status == 403) return _notRegistered;
  if (status == 404 ||
      (status != null && status >= 500) ||
      error.type == DioExceptionType.connectionError ||
      error.type == DioExceptionType.connectionTimeout ||
      error.type == DioExceptionType.sendTimeout ||
      error.type == DioExceptionType.receiveTimeout) {
    return _serverUpdatingMessage;
  }
  return _serverUpdatingMessage;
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

class _DigitCodeInputFormatter extends TextInputFormatter {
  const _DigitCodeInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final selectionEnd = newValue.selection.isValid
        ? newValue.selection.extentOffset.clamp(0, newValue.text.length)
        : newValue.text.length;
    final prefixDigits = newValue.text
        .substring(0, selectionEnd)
        .replaceAll(RegExp(r'\D'), '');
    final digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    final clipped = digits.length > 6 ? digits.substring(0, 6) : digits;
    final offset = prefixDigits.length.clamp(0, clipped.length);
    return TextEditingValue(
      text: clipped,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}

class GroupedCodeController extends TextEditingController {
  @override
  TextSpan buildTextSpan({
    required BuildContext context,
    TextStyle? style,
    required bool withComposing,
  }) {
    if (text.length <= 3) {
      return TextSpan(text: text, style: style);
    }
    final baseStyle = style ?? const TextStyle();
    final normalSpacing = baseStyle.letterSpacing ?? 4;
    return TextSpan(
      style: baseStyle,
      children: [
        TextSpan(text: text.substring(0, 2)),
        TextSpan(
          text: text.substring(2, 3),
          style: baseStyle.copyWith(letterSpacing: normalSpacing + 18),
        ),
        TextSpan(text: text.substring(3)),
      ],
    );
  }
}

class LookupScreen extends ConsumerStatefulWidget {
  const LookupScreen({super.key});

  @override
  ConsumerState<LookupScreen> createState() => _LookupScreenState();
}

class _LookupScreenState extends ConsumerState<LookupScreen> {
  final _code = GroupedCodeController();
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
          .read(apiProvider)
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

  Future<void> _openSettings() async {
    final messenger =
        _messenger.currentState ?? ScaffoldMessenger.maybeOf(context);
    await showDialog<void>(
      context: context,
      builder: (_) => OwnerSettingsDialog(
        onNotice: (text) =>
            messenger?.showSnackBar(SnackBar(content: Text(text))),
        onSignOutError: (message) {
          if (mounted) setState(() => _error = message);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) => CashierPage(
    titleWidget: const ParthVastraBrand(),
    padding: const EdgeInsets.fromLTRB(
      OwnerSpace.s24,
      OwnerSpace.s8,
      OwnerSpace.s24,
      OwnerSpace.s24,
    ),
    actions: [
      IconButton(
        key: const ValueKey('settings_button'),
        tooltip: 'Settings',
        icon: const Icon(Icons.settings_outlined),
        onPressed: _busy ? null : () => unawaited(_openSettings()),
      ),
    ],
    children: [
      const Text(
        'Find a customer',
        style: TextStyle(
          fontSize: 26,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.4,
          color: OwnerColors.ink,
        ),
      ),
      const SizedBox(height: OwnerSpace.s4),
      const Text(
        'Enter the customer’s 6-digit pass code.',
        style: TextStyle(fontSize: 14, color: OwnerColors.muted),
      ),
      const SizedBox(height: OwnerSpace.s16),
      TextField(
        key: const ValueKey('customer_code_input'),
        controller: _code,
        autofocus: true,
        enabled: !_busy,
        keyboardType: TextInputType.number,
        textAlign: TextAlign.center,
        style: const TextStyle(
          fontSize: 32,
          letterSpacing: 4,
          fontWeight: FontWeight.w700,
          color: OwnerColors.ink,
          fontFeatures: [FontFeature.tabularFigures()],
        ),
        inputFormatters: const [_DigitCodeInputFormatter()],
        decoration: const InputDecoration(
          hintText: '123 456',
          contentPadding: EdgeInsets.symmetric(
            horizontal: OwnerSpace.s16,
            vertical: OwnerSpace.s16,
          ),
        ),
        onSubmitted: (_) => _lookup(),
      ),
      const SizedBox(height: OwnerSpace.s16),
      FilledButton(
        key: const ValueKey('lookup_submit_button'),
        onPressed: _busy ? null : _lookup,
        child: _busy
            ? const Row(
                mainAxisSize: MainAxisSize.min,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  ),
                  SizedBox(width: OwnerSpace.s12),
                  Flexible(child: Text('Looking up…')),
                ],
              )
            : const Text('Find card'),
      ),
      InlineError(_error),
    ],
  );
}

class OwnerSettingsDialog extends ConsumerStatefulWidget {
  const OwnerSettingsDialog({
    super.key,
    required this.onNotice,
    required this.onSignOutError,
  });

  final ValueChanged<String> onNotice;
  final ValueChanged<String> onSignOutError;

  @override
  ConsumerState<OwnerSettingsDialog> createState() =>
      _OwnerSettingsDialogState();
}

class _OwnerSettingsDialogState extends ConsumerState<OwnerSettingsDialog> {
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmController = TextEditingController();
  final _cooldown = ResendCooldown();

  String? _linkedPhone;
  String? _pendingPhone;
  bool _editingPhone = false;
  bool _editingPassword = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _linkedPhone = ref.read(authGatewayProvider).currentUserPhone;
  }

  @override
  void dispose() {
    _phoneController.dispose();
    _otpController.dispose();
    _passwordController.dispose();
    _confirmController.dispose();
    _cooldown.dispose();
    super.dispose();
  }

  Future<void> _sendPhoneOtp({bool resend = false}) async {
    if (_busy) return;
    if (resend && !_cooldown.canResend) return;
    final destination = resend
        ? _pendingPhone
        : normalizeIndianPhone(_phoneController.text);
    if (destination == null) {
      setState(
        () => _error =
            'Enter a valid 10-digit Indian mobile number starting with 6–9.',
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(authGatewayProvider).updatePhone(destination);
      if (!mounted) return;
      _cooldown.start();
      setState(() => _pendingPhone = destination);
      if (resend) {
        _otpController.clear();
        widget.onNotice('New code sent');
      }
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = mapPhoneAuthError(error, isVerify: false));
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error =
              'Could not send SMS code. Check your connection and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyPhoneOtp() async {
    if (_busy) return;
    final phone = _pendingPhone;
    if (phone == null) return;
    final code = _otpController.text.trim();
    if (!RegExp(r'^[0-9]{6}$').hasMatch(code)) {
      setState(() => _error = 'Enter the 6-digit SMS code.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authGatewayProvider)
          .verifyPhoneChangeOtp(phone: phone, token: code);
      if (!mounted) return;
      _cooldown.reset();
      _phoneController.clear();
      _otpController.clear();
      setState(() {
        _linkedPhone = phone;
        _pendingPhone = null;
        _editingPhone = false;
      });
      widget.onNotice('Mobile number verified');
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = mapPhoneAuthError(error, isVerify: true));
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error =
              'Could not verify mobile number. Check your connection.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _updatePassword() async {
    if (_busy) return;
    final next = _passwordController.text;
    if (next.length < 8) {
      setState(() => _error = 'Use at least 8 characters.');
      return;
    }
    if (next != _confirmController.text) {
      setState(() => _error = 'Passwords do not match.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(authGatewayProvider).updatePassword(next);
      if (!mounted) return;
      _passwordController.clear();
      _confirmController.clear();
      setState(() => _editingPassword = false);
      widget.onNotice('Password updated');
    } on AuthException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = 'Could not update password. Check your connection.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signOut() async {
    if (_busy) return;
    ref.read(authNoticeProvider).value = null;
    ref.read(verifiedOwnerProvider).value = null;
    Navigator.of(context).pop();
    try {
      await ref.read(authGatewayProvider).signOut();
    } on AuthException catch (error) {
      widget.onSignOutError(error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final flags = ref.watch(authFlagsProvider);
    final hasPhone = _linkedPhone != null && _linkedPhone!.isNotEmpty;
    final compactButton = FilledButton.styleFrom(
      minimumSize: const Size(96, 48),
    );

    return AlertDialog(
      title: const Text('Settings'),
      content: SizedBox(
        width: 380,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (flags.phone) ...[
                Container(
                  padding: const EdgeInsets.all(OwnerSpace.s16),
                  decoration: BoxDecoration(
                    color: OwnerColors.bg,
                    borderRadius: BorderRadius.circular(OwnerRadius.control),
                    border: Border.all(color: OwnerColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          const Icon(
                            Icons.phone_android,
                            size: 18,
                            color: OwnerColors.primary,
                          ),
                          const SizedBox(width: OwnerSpace.s8),
                          Expanded(
                            child: Text(
                              'Mobile number',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: OwnerSpace.s8,
                              vertical: OwnerSpace.s4,
                            ),
                            decoration: BoxDecoration(
                              color: hasPhone
                                  ? OwnerColors.primary.withValues(alpha: 0.1)
                                  : OwnerColors.surface,
                              borderRadius: BorderRadius.circular(999),
                              border: Border.all(
                                color: hasPhone
                                    ? OwnerColors.primary.withValues(alpha: 0.35)
                                    : OwnerColors.border,
                              ),
                            ),
                            child: Text(
                              hasPhone ? 'Verified' : 'Not linked',
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                                color: hasPhone
                                    ? OwnerColors.primary
                                    : OwnerColors.muted,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: OwnerSpace.s12),
                      if (!_editingPhone) ...[
                        Text(
                          hasPhone
                              ? maskIndianPhone(_linkedPhone!)
                              : 'No mobile number added',
                          key: const ValueKey('settings_phone_status'),
                          style: TextStyle(
                            fontSize: hasPhone ? 16 : 14,
                            fontWeight: hasPhone
                                ? FontWeight.w600
                                : FontWeight.normal,
                            color: OwnerColors.ink,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                        const SizedBox(height: OwnerSpace.s12),
                        OutlinedButton.icon(
                          key: const ValueKey('settings_manage_phone_button'),
                          onPressed: _busy
                              ? null
                              : () => setState(() {
                                  _editingPhone = true;
                                  _editingPassword = false;
                                  _pendingPhone = null;
                                  _error = null;
                                }),
                          icon: const Icon(Icons.sms_outlined, size: 18),
                          label: Text(
                            hasPhone
                                ? 'Change mobile number'
                                : 'Add mobile number',
                          ),
                        ),
                      ] else if (_pendingPhone == null) ...[
                        const Text(
                          'Verify a +91 number to sign in with SMS OTP on this same account.',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: OwnerColors.muted,
                          ),
                        ),
                        const SizedBox(height: OwnerSpace.s12),
                        TextField(
                          key: const ValueKey('settings_phone_input'),
                          controller: _phoneController,
                          enabled: !_busy,
                          keyboardType: TextInputType.phone,
                          autofillHints: const [
                            AutofillHints.telephoneNumberNational,
                            AutofillHints.telephoneNumber,
                          ],
                          decoration: const InputDecoration(
                            labelText: 'Mobile number',
                            prefixText: '+91 ',
                            floatingLabelBehavior: FloatingLabelBehavior.always,
                            hintText: '9876543210',
                          ),
                          onSubmitted: (_) => _sendPhoneOtp(),
                        ),
                        const SizedBox(height: OwnerSpace.s12),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            TextButton(
                              onPressed: _busy
                                  ? null
                                  : () => setState(() {
                                      _editingPhone = false;
                                      _error = null;
                                    }),
                              child: const Text('Cancel'),
                            ),
                            const SizedBox(width: OwnerSpace.s8),
                            FilledButton(
                              key: const ValueKey('settings_send_otp_button'),
                              style: compactButton,
                              onPressed: _busy ? null : () => _sendPhoneOtp(),
                              child: Text(_busy ? 'Sending…' : 'Send code'),
                            ),
                          ],
                        ),
                      ] else ...[
                        Text(
                          'Enter the 6-digit SMS code sent to $_pendingPhone.',
                          style: const TextStyle(
                            fontSize: 13,
                            color: OwnerColors.ink,
                          ),
                        ),
                        const SizedBox(height: 12),
                        OtpCodeField(
                          fieldKey: const ValueKey('settings_otp_input'),
                          controller: _otpController,
                          enabled: !_busy,
                          hasError: _error != null,
                          onSubmitted: _verifyPhoneOtp,
                        ),
                        const SizedBox(height: 10),
                        OtpResendRow(
                          buttonKey: const ValueKey(
                            'settings_resend_otp_button',
                          ),
                          cooldown: _cooldown,
                          busy: _busy,
                          onResend: () => _sendPhoneOtp(resend: true),
                        ),
                        const SizedBox(height: 10),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            TextButton(
                              onPressed: _busy
                                  ? null
                                  : () => setState(() {
                                      _pendingPhone = null;
                                      _otpController.clear();
                                      _cooldown.reset();
                                      _error = null;
                                    }),
                              child: const Text('Back'),
                            ),
                            const SizedBox(width: 8),
                            FilledButton(
                              key: const ValueKey('settings_verify_otp_button'),
                              style: compactButton,
                              onPressed: _busy ? null : _verifyPhoneOtp,
                              child: Text(_busy ? 'Verifying…' : 'Verify'),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 12),
              ],
              if (!_editingPassword) ...[
                ListTile(
                  key: const ValueKey('settings_change_password_tile'),
                  leading: const Icon(Icons.lock_reset),
                  title: const Text('Change password'),
                  contentPadding: EdgeInsets.zero,
                  enabled: !_busy,
                  onTap: () => setState(() {
                    _editingPassword = true;
                    _editingPhone = false;
                    _pendingPhone = null;
                    _cooldown.reset();
                    _error = null;
                  }),
                ),
                ListTile(
                  key: const ValueKey('settings_signout_tile'),
                  leading: const Icon(Icons.logout),
                  title: const Text('Sign out'),
                  contentPadding: EdgeInsets.zero,
                  enabled: !_busy,
                  onTap: () => unawaited(_signOut()),
                ),
              ] else ...[
                Text(
                  'Change password',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _passwordController,
                  enabled: !_busy,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'New password'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _confirmController,
                  enabled: !_busy,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: 'Confirm password',
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                              _editingPassword = false;
                              _error = null;
                            }),
                      child: const Text('Cancel'),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      style: compactButton,
                      onPressed: _busy ? null : _updatePassword,
                      child: Text(_busy ? 'Saving…' : 'Update'),
                    ),
                  ],
                ),
              ],
              InlineError(_error),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(),
          child: const Text('Close'),
        ),
      ],
    );
  }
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
          .read(apiProvider)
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
    final blocked = _busy || _pending != null;
    final activeColor =
        _card.giftReady ? OwnerColors.success : OwnerColors.primary;

    return PopScope(
      canPop: !blocked,
      child: CashierPage(
        titleWidget: const ParthVastraBrand(),
        padding: const EdgeInsets.fromLTRB(
          OwnerSpace.s24,
          OwnerSpace.s8,
          OwnerSpace.s24,
          OwnerSpace.s24,
        ),
        children: [
          Text(
            _card.name,
            style: const TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.w700,
              letterSpacing: -0.3,
              color: OwnerColors.ink,
            ),
          ),
          const SizedBox(height: OwnerSpace.s4),
          Text(
            'Cycle ${_card.cycle}',
            style: const TextStyle(fontSize: 14, color: OwnerColors.muted),
          ),
          const SizedBox(height: OwnerSpace.s24),
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: OwnerSpace.s24,
              vertical: OwnerSpace.s24,
            ),
            decoration: BoxDecoration(
              color: OwnerColors.surface,
              borderRadius: BorderRadius.circular(OwnerRadius.card),
              border: Border.all(color: OwnerColors.border),
            ),
            child: Column(
              children: [
                Text(
                  '${_card.stamps} / ${_card.required}',
                  key: const ValueKey('stamp_count_text'),
                  style: const TextStyle(
                    fontSize: 48,
                    fontWeight: FontWeight.w700,
                    height: 1.05,
                    color: OwnerColors.ink,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(height: OwnerSpace.s8),
                Semantics(
                  liveRegion: _card.giftReady,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      if (_card.giftReady) ...[
                        const Icon(
                          Icons.check_circle_outline,
                          size: 18,
                          color: OwnerColors.success,
                        ),
                        const SizedBox(width: OwnerSpace.s4),
                      ],
                      Flexible(
                        child: Text(
                          _card.giftReady
                              ? 'Gift ready to redeem'
                              : 'Stamps collected',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                            color: _card.giftReady
                                ? OwnerColors.success
                                : OwnerColors.muted,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: OwnerSpace.s24),
                Semantics(
                  label: '${_card.stamps} of ${_card.required} stamps',
                  child: ExcludeSemantics(
                    child: Wrap(
                      alignment: WrapAlignment.center,
                      spacing: OwnerSpace.s12,
                      runSpacing: OwnerSpace.s12,
                      children: List.generate(_card.required, (index) {
                        final last = index == _card.required - 1;
                        final filled =
                            index < _card.stamps || (last && _card.giftReady);
                        return Container(
                          key: ValueKey('stamp_slot_$index'),
                          width: 40,
                          height: 40,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: filled ? activeColor : OwnerColors.bg,
                            border: Border.all(
                              color: filled
                                  ? activeColor
                                  : last
                                  ? OwnerColors.primary.withValues(alpha: 0.45)
                                  : OwnerColors.border,
                              width: 1,
                            ),
                          ),
                          child: Icon(
                            last
                                ? Icons.card_giftcard
                                : filled
                                ? Icons.check
                                : Icons.circle_outlined,
                            size: last || filled ? 20 : 12,
                            color: filled
                                ? OwnerColors.onPrimary
                                : last
                                ? OwnerColors.primary
                                : OwnerColors.border,
                          ),
                        );
                      }),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: OwnerSpace.s24),
          FilledButton(
            key: const ValueKey('card_primary_action'),
            onPressed: blocked
                ? null
                : () => _start(
                    _card.giftReady ? CardAction.redeem : CardAction.stamp,
                  ),
            child: _busy
                ? const Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      ),
                      SizedBox(width: OwnerSpace.s12),
                      Flexible(child: Text('Updating…')),
                    ],
                  )
                : Text(
                    _card.giftReady
                        ? CardAction.redeem.label
                        : CardAction.stamp.label,
                  ),
          ),
          if (_card.stamps > 0) ...[
            const SizedBox(height: OwnerSpace.s12),
            OutlinedButton(
              key: const ValueKey('card_undo_action'),
              onPressed: blocked ? null : () => _start(CardAction.undo),
              child: Text(CardAction.undo.label),
            ),
          ],
          if (!_busy && _pending != null) ...[
            const SizedBox(height: OwnerSpace.s12),
            OutlinedButton(
              key: const ValueKey('card_retry_action'),
              onPressed: _send,
              child: Text('Retry: ${_pending!.$1.label}'),
            ),
          ],
          InlineError(_error),
        ],
      ),
    );
  }
}
