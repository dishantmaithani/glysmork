from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication

from users.moderation import SUSPENDED_CODE, SUSPENDED_MESSAGE, is_suspended


class ActiveJWTAuthentication(JWTAuthentication):
    """
    JWT login that also refuses suspended accounts on every API request.
    (The old BanEnforcementMiddleware only saw session logins, so banned members
    using the app's login token were never actually stopped.)
    Deleted accounts are refused by simplejwt itself, because they are made inactive.
    """

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if is_suspended(user):
            raise AuthenticationFailed({"detail": SUSPENDED_MESSAGE, "code": SUSPENDED_CODE}, code=SUSPENDED_CODE)
        return user
