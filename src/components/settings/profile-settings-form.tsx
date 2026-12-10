import ProfileForm, { type ProfileFormValues } from "@/components/profile/profile-form";

type ProfileSettingsFormProps = {
  username: string;
  initialValues: ProfileFormValues;
};

export default function ProfileSettingsForm({
  username,
  initialValues,
}: ProfileSettingsFormProps) {
  return (
    <section>
      <div className="border-b border-slate-200 pb-5">
        <h2 className="text-xl font-semibold text-slate-950">
          Personal profile
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Keep the details used across your family health vault accurate.
        </p>
      </div>
      <ProfileForm username={username} initialValues={initialValues} mode="settings" />
    </section>
  );
}
