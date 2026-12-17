from rest_framework import serializers


class TryOnRequestSerializer(serializers.Serializer):
    photo = serializers.ImageField()
    lookId = serializers.CharField(max_length=80)
    pieceIds = serializers.ListField(
        child=serializers.CharField(max_length=80), min_length=1, max_length=3
    )
    pieceThumbs = serializers.ListField(
        child=serializers.CharField(max_length=260), min_length=1, max_length=3
    )
    pieceNames = serializers.ListField(
        child=serializers.CharField(max_length=180), min_length=1, max_length=3
    )

    def validate(self, attrs):
        lengths = {len(attrs[field]) for field in ("pieceIds", "pieceThumbs", "pieceNames")}
        if len(lengths) != 1:
            raise serializers.ValidationError("Selected product details do not match.")
        if len(set(attrs["pieceIds"])) != len(attrs["pieceIds"]):
            raise serializers.ValidationError("Select each outfit item only once.")
        return attrs
