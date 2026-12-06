import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const smsUnavailableMessage =
    'SMS sign-in is not available right now, use email instead';
const ownerOnlyMessage = 'This app is for the store owner only.';
const ownerOAuthRedirectUrl = 'com.parthfashion.owner://login-callback';

/// Normalizes an Indian 10-digit mobile number to E.164 (`+91XXXXXXXXXX`).
///
/// Strips spaces, hyphens, parentheses, a leading `+91` or 12-digit `91`
/// country prefix, and a leading `0`. Returns `null` unless the remaining local
/// number matches `^[6-9]\d{9}$`.
String? normalizeIndianPhone(String raw) {
  var cleaned = raw.replaceAll(RegExp(r'[\s\-()]+'), '');
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.substring(3);
  } else if (cleaned.startsWith('91') && cleaned.length == 12) {
    cleaned = cleaned.substring(2);
  }
  while (cleaned.startsWith('0')) {
    cleaned = cleaned.substring(1);
  }
  if (!RegExp(r'^[6-9]\d{9}$').hasMatch(cleaned)) {
    return null;
  }
  return '+91$cleaned';
}

/// Formats an Indian mobile number for UI display, e.g. `+91 98••• ••210`.
String maskIndianPhone(String raw) {
  var digits = raw.replaceAll(RegExp(r'\D'), '');
  if (digits.startsWith('91') && digits.length == 12) {
    digits = digits.substring(2);
  }
  while (digits.startsWith('0') && digits.length > 10) {
    digits = digits.substring(1);
  }
  if (digits.length == 10) {
    return '+91 ${digits.substring(0, 2)}••• ••${digits.substring(7)}';
  }
  if (digits.length > 4) {
    return '•••${digits.substring(digits.length - 4)}';
  }
  return raw;
}

/// Maps Supabase Auth exceptions during phone OTP login/linking into clear
/// inline user messages.
String mapPhoneAuthError(Object error, {bool isVerify = false}) {
  if (error is! AuthException) {
    return 'Request failed. Check your connection and try again.';
  }
  final code = (error.code ?? '').toLowerCase();
  final status = error.statusCode ?? '';
  final message = error.message.toLowerCase();

  if (code == 'phone_provider_disabled' ||
      message.contains('phone logins are disabled') ||
      message.contains('unsupported phone provider') ||
      message.contains('sms provider') ||
      message.contains('provider is not enabled') ||
      message.contains('not configured')) {
    return smsUnavailableMessage;
  }

  if (status == '429' ||
      code == 'over_sms_send_rate_limit' ||
      code == 'over_request_rate_limit' ||
      code == 'over_email_send_rate_limit' ||
      message.contains('rate limit') ||
      message.contains('too many') ||
      message.contains('only request this after')) {
    return 'Too many attempts. Wait a moment and try again.';
  }

  if (code == 'otp_expired' || message.contains('expired')) {
    return 'This code has expired. Tap Resend code to get a new one.';
  }

  if (code == 'phone_exists' ||
      message.contains('already registered') ||
      message.contains('already exists')) {
    return 'This mobile number is already linked to another account.';
  }

  if (!isVerify &&
      (code == 'user_not_found' ||
          code == 'signup_disabled' ||
          message.contains('signups not allowed') ||
          message.contains('user not found') ||
          message.contains('not registered'))) {
    return 'This mobile number is not registered as store staff.';
  }

  if (isVerify &&
      (code == 'otp_disabled' ||
          message.contains('invalid') ||
          message.contains('token') ||
          message.contains('otp') ||
          message.contains('incorrect') ||
          message.contains('wrong') ||
          message.contains('verification'))) {
    return 'Incorrect code. Check the 6-digit SMS code and try again.';
  }

  final trimmed = error.message.trim();
  return trimmed.isNotEmpty
      ? trimmed
      : 'Request failed. Check your connection and try again.';
}

/// Tracks a resend cooldown countdown (default 30 seconds).
class ResendCooldown extends ChangeNotifier {
  ResendCooldown({
    this.durationSeconds = 30,
    this.tickDuration = const Duration(seconds: 1),
  }) : assert(durationSeconds > 0);

  final int durationSeconds;
  final Duration tickDuration;

  Timer? _timer;
  int _remainingSeconds = 0;

  int get remainingSeconds => _remainingSeconds;
  bool get isActive => _remainingSeconds > 0;
  bool get canResend => _remainingSeconds == 0;

  void start() {
    _timer?.cancel();
    _remainingSeconds = durationSeconds;
    notifyListeners();
    _timer = Timer.periodic(tickDuration, (timer) {
      if (_remainingSeconds <= 1) {
        _remainingSeconds = 0;
        timer.cancel();
        _timer = null;
      } else {
        _remainingSeconds -= 1;
      }
      notifyListeners();
    });
  }

  void reset() {
    _timer?.cancel();
    _timer = null;
    if (_remainingSeconds != 0) {
      _remainingSeconds = 0;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _timer = null;
    super.dispose();
  }
}

/// Abstraction over Supabase Auth operations used by the owner UI so widget
/// tests can substitute an in-memory implementation.
abstract class OwnerAuthGateway {
  String? get currentUserId;
  String? get currentUserPhone;

  Future<void> signInWithPassword({
    required String email,
    required String password,
  });

  Future<void> signInWithGoogle();

  Future<void> signInWithOtp({
    required String phone,
    bool shouldCreateUser = false,
  });

  Future<void> verifySmsOtp({
    required String phone,
    required String token,
  });

  Future<void> updatePassword(String password);

  Future<void> updatePhone(String phone);

  Future<void> verifyPhoneChangeOtp({
    required String phone,
    required String token,
  });

  Future<void> signOut();
}

class SupabaseOwnerAuthGateway implements OwnerAuthGateway {
  SupabaseOwnerAuthGateway([GoTrueClient? client]) : _client = client;

  final GoTrueClient? _client;
  GoTrueClient get _auth => _client ?? Supabase.instance.client.auth;

  @override
  String? get currentUserId => _auth.currentUser?.id;

  @override
  String? get currentUserPhone {
    final phone = _auth.currentUser?.phone;
    if (phone == null || phone.trim().isEmpty) return null;
    return phone.trim();
  }

  @override
  Future<void> signInWithPassword({
    required String email,
    required String password,
  }) async {
    await _auth.signInWithPassword(email: email, password: password);
  }

  @override
  Future<void> signInWithGoogle() async {
    await _auth.signInWithOAuth(
      OAuthProvider.google,
      redirectTo: ownerOAuthRedirectUrl,
      authScreenLaunchMode: LaunchMode.externalApplication,
    );
  }

  @override
  Future<void> signInWithOtp({
    required String phone,
    bool shouldCreateUser = false,
  }) async {
    await _auth.signInWithOtp(phone: phone, shouldCreateUser: shouldCreateUser);
  }

  @override
  Future<void> verifySmsOtp({
    required String phone,
    required String token,
  }) async {
    await _auth.verifyOTP(phone: phone, token: token, type: OtpType.sms);
  }

  @override
  Future<void> updatePassword(String password) async {
    await _auth.updateUser(UserAttributes(password: password));
  }

  @override
  Future<void> updatePhone(String phone) async {
    await _auth.updateUser(UserAttributes(phone: phone));
  }

  @override
  Future<void> verifyPhoneChangeOtp({
    required String phone,
    required String token,
  }) async {
    await _auth.verifyOTP(
      phone: phone,
      token: token,
      type: OtpType.phoneChange,
    );
  }

  @override
  Future<void> signOut() async {
    await _auth.signOut(scope: SignOutScope.local);
  }
}
