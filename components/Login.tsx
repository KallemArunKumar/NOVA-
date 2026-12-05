
import React, { useState } from 'react';
import { MOCK_OTP } from '../constants';

interface LoginProps {
  onLogin: (phoneNumber: string, nickname: string) => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [step, setStep] = useState<'phone' | 'otp' | 'nickname'>('phone');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');

  const handleSendOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneNumber.length < 10) {
      setError('Enter a valid phone number');
      return;
    }
    setError('');
    setStep('otp');
    // In a real app, this would call an API
    alert(`Debug: Mock OTP is ${MOCK_OTP}`);
  };

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (otp !== MOCK_OTP) {
      setError('Invalid OTP');
      return;
    }
    setError('');
    setStep('nickname');
  };

  const handleFinish = (e: React.FormEvent) => {
    e.preventDefault();
    if (nickname.trim().length < 2) {
      setError('Please provide a nickname');
      return;
    }
    onLogin(phoneNumber, nickname);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/20 via-gray-950 to-black">
      <div className="w-full max-w-md bg-glass p-8 rounded-3xl shadow-2xl space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold font-outfit text-white">Nova</h1>
          <p className="text-gray-400">Next-gen Voice Assistant</p>
        </div>

        {step === 'phone' && (
          <form onSubmit={handleSendOtp} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Phone Number</label>
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-xl text-white focus:ring-2 focus:ring-blue-500 transition-all outline-none"
                placeholder="e.g. +1 234 567 8900"
              />
            </div>
            <button className="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30 transition-all">
              Send OTP
            </button>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">Enter OTP</label>
              <input
                type="text"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-xl text-white tracking-[1em] text-center text-xl focus:ring-2 focus:ring-blue-500 transition-all outline-none"
                maxLength={6}
              />
            </div>
            <button className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-indigo-500/30 transition-all">
              Verify & Continue
            </button>
          </form>
        )}

        {step === 'nickname' && (
          <form onSubmit={handleFinish} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">What should I call you?</label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-xl text-white focus:ring-2 focus:ring-blue-500 transition-all outline-none"
                placeholder="Enter your nickname"
              />
            </div>
            <button className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-lg shadow-emerald-500/30 transition-all">
              Get Started
            </button>
          </form>
        )}

        {error && <p className="text-red-400 text-sm text-center font-medium animate-pulse">{error}</p>}
        
        <div className="pt-4 text-center">
           <p className="text-xs text-gray-500 px-8 leading-relaxed">
             By continuing, you agree to grant microphone permissions for the AI interaction.
           </p>
        </div>
      </div>
    </div>
  );
};
