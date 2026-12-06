import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:parth_loyalty/auth_helpers.dart';
import 'package:parth_loyalty/owner.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class FakeOwnerAuthGateway implements OwnerAuthGateway {
  FakeOwnerAuthGateway({this.currentUserId, this.currentUserPhone});

  @override
  String? currentUserId;

  @override
  String? currentUserPhone;

  final List<({String email, String password})> passwordLogins = [];
  int googleSignInCalls = 0;
  final List<({String phone, bool shouldCreateUser})> otpRequests = [];
  final List<({String phone, String token})> smsVerifications = [];
  final List<String> phoneUpdates = [];
  final List<({String phone, String token})> phoneChangeVerifications = [];

  Future<void> Function(String phone, bool shouldCreateUser)? onSignInWithOtp;
  Future<void> Function(String phone, String token)? onVerifySmsOtp;
  Future<void> Function(String phone)? onUpdatePhone;
  Future<void> Function(String phone, String token)? onVerifyPhoneChangeOtp;

  @override
  Future<void> signInWithPassword({
    required String email,
    required String password,
  }) async {
    passwordLogins.add((email: email, password: password));
  }

  @override
  Future<void> signInWithGoogle() async {
    googleSignInCalls += 1;
  }

  @override
  Future<void> signInWithOtp({
    required String phone,
    bool shouldCreateUser = false,
  }) async {
    otpRequests.add((phone: phone, shouldCreateUser: shouldCreateUser));
    if (onSignInWithOtp != null) {
      await onSignInWithOtp!(phone, shouldCreateUser);
    }
  }

  @override
  Future<void> verifySmsOtp({
    required String phone,
    required String token,
  }) async {
    smsVerifications.add((phone: phone, token: token));
    if (onVerifySmsOtp != null) {
      await onVerifySmsOtp!(phone, token);
    }
  }

  @override
  Future<void> updatePassword(String password) async {}

  @override
  Future<void> updatePhone(String phone) async {
    phoneUpdates.add(phone);
    if (onUpdatePhone != null) {
      await onUpdatePhone!(phone);
    }
  }

  @override
  Future<void> verifyPhoneChangeOtp({
    required String phone,
    required String token,
  }) async {
    phoneChangeVerifications.add((phone: phone, token: token));
    if (onVerifyPhoneChangeOtp != null) {
      await onVerifyPhoneChangeOtp!(phone, token);
    }
    currentUserPhone = phone;
  }

  @override
  Future<void> signOut() async {}
}

Widget _wrap({
  required OwnerAuthGateway gateway,
  required ({bool email, bool phone}) flags,
  required Widget child,
}) => ProviderScope(
  overrides: [
    authGatewayProvider.overrideWithValue(gateway),
    authFlagsProvider.overrideWithValue(flags),
  ],
  child: MaterialApp(
    theme: buildOwnerTheme(),
    home: child,
  ),
);

void main() {
  group('Indian phone normalization and masking', () {
    test('accepts valid 10-digit numbers starting with 6-9', () {
      expect(normalizeIndianPhone('9876543210'), '+919876543210');
      expect(normalizeIndianPhone('6000000000'), '+916000000000');
      expect(normalizeIndianPhone('7123456789'), '+917123456789');
      expect(normalizeIndianPhone('8999999999'), '+918999999999');
      expect(normalizeIndianPhone('9187654321'), '+919187654321');
    });

    test('strips spaces, hyphens, leading 0, +91, and 12-digit 91', () {
      expect(normalizeIndianPhone('98765 43210'), '+919876543210');
      expect(normalizeIndianPhone('098765 43210'), '+919876543210');
      expect(normalizeIndianPhone('+91 98765-43210'), '+919876543210');
      expect(normalizeIndianPhone('+9109876543210'), '+919876543210');
      expect(normalizeIndianPhone('919876543210'), '+919876543210');
    });

    test('rejects invalid prefixes, lengths, and non-digits', () {
      expect(normalizeIndianPhone(''), isNull);
      expect(normalizeIndianPhone('5876543210'), isNull);
      expect(normalizeIndianPhone('05876543210'), isNull);
      expect(normalizeIndianPhone('1234567890'), isNull);
      expect(normalizeIndianPhone('987654321'), isNull);
      expect(normalizeIndianPhone('98765432101'), isNull);
      expect(normalizeIndianPhone('98765abcde'), isNull);
    });

    test('masks Indian phone numbers cleanly', () {
      expect(maskIndianPhone('+919876543210'), '+91 98••• ••210');
      expect(maskIndianPhone('919876543210'), '+91 98••• ••210');
      expect(maskIndianPhone('9876543210'), '+91 98••• ••210');
    });

    test('maps Supabase phone auth errors into user messages', () {
      expect(
        mapPhoneAuthError(
          const AuthException(
            'Phone logins are disabled',
            code: 'phone_provider_disabled',
          ),
        ),
        smsUnavailableMessage,
      );
      expect(
        mapPhoneAuthError(
          const AuthException(
            'Too many requests',
            statusCode: '429',
            code: 'over_sms_send_rate_limit',
          ),
        ),
        'Too many attempts. Wait a moment and try again.',
      );
      expect(
        mapPhoneAuthError(
          const AuthException('Token has expired', code: 'otp_expired'),
          isVerify: true,
        ),
        'This code has expired. Tap Resend code to get a new one.',
      );
      expect(
        mapPhoneAuthError(
          const AuthException('Invalid OTP token'),
          isVerify: true,
        ),
        'Incorrect code. Check the 6-digit SMS code and try again.',
      );
      expect(
        mapPhoneAuthError(
          const AuthException(
            'Signups not allowed for otp',
            code: 'user_not_found',
          ),
          isVerify: false,
        ),
        'This mobile number is not registered as store staff.',
      );
    });
  });

  group('ResendCooldown controller', () {
    testWidgets('counts down 30 seconds before allowing resend', (
      tester,
    ) async {
      final cooldown = ResendCooldown();
      addTearDown(cooldown.dispose);

      expect(cooldown.canResend, isTrue);
      expect(cooldown.remainingSeconds, 0);

      cooldown.start();
      expect(cooldown.canResend, isFalse);
      expect(cooldown.isActive, isTrue);
      expect(cooldown.remainingSeconds, 30);

      await tester.pump(const Duration(seconds: 1));
      expect(cooldown.remainingSeconds, 29);

      await tester.pump(const Duration(seconds: 28));
      expect(cooldown.remainingSeconds, 1);
      expect(cooldown.canResend, isFalse);

      await tester.pump(const Duration(seconds: 1));
      expect(cooldown.remainingSeconds, 0);
      expect(cooldown.canResend, isTrue);
      expect(cooldown.isActive, isFalse);
    });
  });

  group('LoginScreen flag gating and Mobile OTP UI', () {
    testWidgets('hides Mobile option when OWNER_PHONE_LOGIN is false', (
      tester,
    ) async {
      final gateway = FakeOwnerAuthGateway();
      await tester.pumpWidget(
        _wrap(
          gateway: gateway,
          flags: (email: true, phone: false),
          child: const LoginScreen(),
        ),
      );

      expect(find.byKey(const ValueKey('auth_method_toggle')), findsNothing);
      expect(find.text('Mobile'), findsNothing);
      expect(find.byKey(const ValueKey('email_input')), findsOneWidget);
      expect(find.byKey(const ValueKey('phone_input')), findsNothing);
      expect(find.text('Send SMS code'), findsNothing);
    });

    testWidgets(
      'shows Email and Mobile toggle, sends OTP with shouldCreateUser=false, enforces 30s cooldown, and prevents double taps',
      (tester) async {
        final gateway = FakeOwnerAuthGateway();
        final pendingSend = Completer<void>();
        var sendCalls = 0;
        gateway.onSignInWithOtp = (_, _) {
          sendCalls += 1;
          if (sendCalls == 1) {
            return pendingSend.future;
          }
          return Future<void>.value();
        };

        await tester.pumpWidget(
          _wrap(
            gateway: gateway,
            flags: (email: true, phone: true),
            child: const LoginScreen(),
          ),
        );

        expect(find.byKey(const ValueKey('auth_method_toggle')), findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(const ValueKey('auth_method_toggle')),
            matching: find.text('Email'),
          ),
          findsOneWidget,
        );
        expect(find.text('Mobile'), findsOneWidget);

        await tester.tap(find.text('Mobile'));
        await tester.pumpAndSettle();

        expect(find.byKey(const ValueKey('phone_input')), findsOneWidget);
        expect(find.text('+91 '), findsOneWidget);

        // Invalid number starting with 5
        await tester.enterText(
          find.byKey(const ValueKey('phone_input')),
          '5123456789',
        );
        await tester.tap(find.byKey(const ValueKey('send_otp_button')));
        await tester.pump();
        expect(gateway.otpRequests, isEmpty);
        expect(
          find.text(
            'Enter a valid 10-digit Indian mobile number starting with 6–9.',
          ),
          findsOneWidget,
        );

        // Valid formatted number with leading 0 and spaces; double tap ignored
        await tester.enterText(
          find.byKey(const ValueKey('phone_input')),
          '098765 43210',
        );
        await tester.tap(find.byKey(const ValueKey('send_otp_button')));
        await tester.pump();
        await tester.tap(find.byKey(const ValueKey('send_otp_button')));
        await tester.pump();

        expect(gateway.otpRequests, hasLength(1));
        expect(gateway.otpRequests.single.phone, '+919876543210');
        expect(gateway.otpRequests.single.shouldCreateUser, isFalse);

        pendingSend.complete();
        await tester.pumpAndSettle();

        // OTP screen with autofillHints oneTimeCode & 30s countdown
        final otpField = tester.widget<TextField>(
          find.byKey(const ValueKey('otp_input')),
        );
        expect(otpField.autofillHints, contains(AutofillHints.oneTimeCode));
        expect(find.text('Resend code in 30s'), findsOneWidget);

        final resendButton = tester.widget<TextButton>(
          find.byKey(const ValueKey('resend_otp_button')),
        );
        expect(resendButton.onPressed, isNull);

        await tester.pump(const Duration(seconds: 30));
        expect(find.text('Resend code'), findsOneWidget);

        // Wrong OTP inline error, then valid OTP verify
        gateway.onVerifySmsOtp = (_, token) async {
          if (token == '000000') {
            throw const AuthException('Invalid OTP');
          }
        };
        await tester.enterText(
          find.byKey(const ValueKey('otp_input')),
          '000000',
        );
        await tester.tap(find.byKey(const ValueKey('verify_otp_button')));
        await tester.pumpAndSettle();
        expect(
          find.text('Incorrect code. Check the 6-digit SMS code and try again.'),
          findsOneWidget,
        );

        await tester.enterText(
          find.byKey(const ValueKey('otp_input')),
          '123456',
        );
        await tester.pump();
        for (final digit in ['1', '2', '3', '4', '5', '6']) {
          expect(find.text(digit), findsOneWidget);
        }
        await tester.tap(find.byKey(const ValueKey('verify_otp_button')));
        await tester.pumpAndSettle();
        expect(gateway.smsVerifications.last, (
          phone: '+919876543210',
          token: '123456',
        ));
      },
    );

    testWidgets(
      'shows exact fallback message when SMS provider is not configured',
      (tester) async {
        final gateway = FakeOwnerAuthGateway()
          ..onSignInWithOtp = (_, _) async {
            throw const AuthException(
              'Phone logins are disabled',
              code: 'phone_provider_disabled',
            );
          };

        await tester.pumpWidget(
          _wrap(
            gateway: gateway,
            flags: (email: true, phone: true),
            child: const LoginScreen(),
          ),
        );

        await tester.tap(find.text('Mobile'));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('phone_input')),
          '9876543210',
        );
        await tester.tap(find.byKey(const ValueKey('send_otp_button')));
        await tester.pumpAndSettle();

        expect(find.text(smsUnavailableMessage), findsOneWidget);
      },
    );
  });

  group('LookupScreen Settings mobile number linking', () {
    testWidgets('hides Mobile number section when OWNER_PHONE_LOGIN is false', (
      tester,
    ) async {
      final gateway = FakeOwnerAuthGateway(currentUserPhone: '+919876543210');
      await tester.pumpWidget(
        _wrap(
          gateway: gateway,
          flags: (email: true, phone: false),
          child: const LookupScreen(),
        ),
      );

      await tester.tap(find.byKey(const ValueKey('settings_button')));
      await tester.pumpAndSettle();

      expect(find.text('Settings'), findsOneWidget);
      expect(find.text('Mobile number'), findsNothing);
      expect(find.text('Add mobile number'), findsNothing);
      expect(find.text('Change password'), findsOneWidget);
      expect(find.text('Sign out'), findsOneWidget);
    });

    testWidgets(
      'allows adding and displaying masked mobile number via phone_change OTP',
      (tester) async {
        final gateway = FakeOwnerAuthGateway();
        await tester.pumpWidget(
          _wrap(
            gateway: gateway,
            flags: (email: true, phone: true),
            child: const LookupScreen(),
          ),
        );

        await tester.tap(find.byKey(const ValueKey('settings_button')));
        await tester.pumpAndSettle();

        expect(find.text('Mobile number'), findsOneWidget);
        expect(find.text('No mobile number added'), findsOneWidget);
        expect(find.text('Add mobile number'), findsOneWidget);

        await tester.tap(
          find.byKey(const ValueKey('settings_manage_phone_button')),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const ValueKey('settings_phone_input')),
          '+91 98765 43210',
        );
        await tester.tap(
          find.byKey(const ValueKey('settings_send_otp_button')),
        );
        await tester.pumpAndSettle();

        expect(gateway.phoneUpdates, ['+919876543210']);
        expect(find.text('Resend code in 30s'), findsOneWidget);

        await tester.enterText(
          find.byKey(const ValueKey('settings_otp_input')),
          '654321',
        );
        await tester.tap(
          find.byKey(const ValueKey('settings_verify_otp_button')),
        );
        await tester.pumpAndSettle();

        expect(gateway.phoneChangeVerifications, [
          (phone: '+919876543210', token: '654321'),
        ]);
        expect(find.text('+91 98••• ••210'), findsOneWidget);
        expect(find.text('Change mobile number'), findsOneWidget);
      },
    );
  });
}
